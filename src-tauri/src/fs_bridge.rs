//! The file-system half of the desktop bridge. The app's pages call these
//! through `window.fs` (see `bridge.js`), which mirrors the slice of Node's
//! `fs` module the Electron preload exposes, so the same page code runs in
//! either shell.
//!
//! File contents travel as raw bytes in both directions (never as JSON
//! number arrays), and every command is async so a large archive read never
//! blocks the window's event loop. Failures carry Node's error codes
//! (`ENOENT`, `EEXIST`, ...) because the pages branch on them.

use percent_encoding::percent_decode_str;
use serde::Serialize;
use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;
use tauri::ipc::{InvokeBody, Request, Response};

/// A Node-style error: `code` is what callers branch on.
#[derive(Debug, Serialize)]
pub struct FsError {
    pub code: String,
    pub message: String,
    pub syscall: String,
    pub path: Option<String>,
}

impl FsError {
    fn new(code: &str, description: &str, syscall: &str, path: Option<&str>) -> Self {
        let message = match path {
            Some(p) => format!("{code}: {description}, {syscall} '{p}'"),
            None => format!("{code}: {description}, {syscall}"),
        };
        Self {
            code: code.to_string(),
            message,
            syscall: syscall.to_string(),
            path: path.map(str::to_string),
        }
    }

    fn io(e: io::Error, syscall: &str, path: &str) -> Self {
        let (code, description) = io_error_code(&e);
        Self::new(code, description, syscall, Some(path))
    }

    fn invalid(description: &str, syscall: &str) -> Self {
        Self::new("EINVAL", description, syscall, None)
    }
}

/// Node's code and description for an I/O error.
pub fn io_error_code(e: &io::Error) -> (&'static str, &'static str) {
    use io::ErrorKind::*;
    match e.kind() {
        NotFound => ("ENOENT", "no such file or directory"),
        PermissionDenied => ("EACCES", "permission denied"),
        AlreadyExists => ("EEXIST", "file already exists"),
        DirectoryNotEmpty => ("ENOTEMPTY", "directory not empty"),
        NotADirectory => ("ENOTDIR", "not a directory"),
        IsADirectory => ("EISDIR", "illegal operation on a directory"),
        InvalidInput | InvalidData => ("EINVAL", "invalid argument"),
        ReadOnlyFilesystem => ("EROFS", "read-only file system"),
        ResourceBusy => ("EBUSY", "resource busy or locked"),
        CrossesDevices => ("EXDEV", "cross-device link not permitted"),
        StorageFull => ("ENOSPC", "no space left on device"),
        InvalidFilename => ("ENAMETOOLONG", "name too long"),
        _ => ("EIO", "i/o error"),
    }
}

type FsResult<T> = Result<T, FsError>;

/// Open files, keyed by the descriptor handed to the page. Each file has its
/// own lock so reads on different descriptors run side by side.
#[derive(Default)]
pub struct FdTable {
    next: AtomicU32,
    files: Mutex<HashMap<u32, Arc<Mutex<File>>>>,
}

impl FdTable {
    pub fn new() -> Self {
        Self {
            // Descriptors 0-2 are stdio in Node; start after them.
            next: AtomicU32::new(3),
            files: Mutex::new(HashMap::new()),
        }
    }

    fn get(&self, fd: u32) -> FsResult<Arc<Mutex<File>>> {
        self.files
            .lock()
            .unwrap()
            .get(&fd)
            .cloned()
            .ok_or_else(|| FsError::new("EBADF", "bad file descriptor", "read", None))
    }
}

/// Run blocking file work off the async runtime's worker threads.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> FsResult<T> + Send + 'static) -> FsResult<T> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| FsError::new("EIO", &e.to_string(), "spawn", None))?
}

/// Open options for a Node flag string (`r`, `w+`, `ax`, ...).
pub fn open_options(flags: &str) -> Option<OpenOptions> {
    let mut o = OpenOptions::new();
    let exclusive = flags.contains('x');
    let base: String = flags.chars().filter(|c| !matches!(c, 'x' | 's')).collect();
    match base.as_str() {
        "r" => o.read(true),
        "r+" => o.read(true).write(true),
        "w" => o.write(true).truncate(true),
        "w+" => o.read(true).write(true).truncate(true),
        "a" => o.append(true),
        "a+" => o.read(true).append(true),
        _ => return None,
    };
    if base.starts_with('w') || base.starts_with('a') {
        if exclusive {
            o.create_new(true);
        } else {
            o.create(true);
        }
    } else if exclusive {
        return None;
    }
    Some(o)
}

#[tauri::command]
pub async fn fs_open(state: tauri::State<'_, FdTable>, path: String, flags: Option<String>) -> FsResult<u32> {
    let flags = flags.unwrap_or_else(|| "r".into());
    let options = open_options(&flags).ok_or_else(|| FsError::invalid("unsupported open flags", "open"))?;
    let p = path.clone();
    let file = blocking(move || options.open(&p).map_err(|e| FsError::io(e, "open", &p))).await?;
    let fd = state.next.fetch_add(1, Ordering::SeqCst);
    state.files.lock().unwrap().insert(fd, Arc::new(Mutex::new(file)));
    Ok(fd)
}

#[tauri::command]
pub async fn fs_close(state: tauri::State<'_, FdTable>, fd: u32) -> FsResult<()> {
    match state.files.lock().unwrap().remove(&fd) {
        Some(_) => Ok(()),
        None => Err(FsError::new("EBADF", "bad file descriptor", "close", None)),
    }
}

/// Up to `length` bytes from `position` (or the current offset when null),
/// returned as raw bytes; fewer means end of file.
#[tauri::command]
pub async fn fs_read(
    state: tauri::State<'_, FdTable>,
    fd: u32,
    length: usize,
    position: Option<f64>,
) -> FsResult<Response> {
    let file = state.get(fd)?;
    let data = blocking(move || {
        let mut f = file.lock().unwrap();
        if let Some(pos) = position.filter(|p| *p >= 0.0) {
            f.seek(SeekFrom::Start(pos as u64)).map_err(|e| FsError::io(e, "read", ""))?;
        }
        let mut buf = vec![0u8; length];
        let mut filled = 0;
        while filled < length {
            match f.read(&mut buf[filled..]) {
                Ok(0) => break,
                Ok(n) => filled += n,
                Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                Err(e) => return Err(FsError::io(e, "read", "")),
            }
        }
        buf.truncate(filled);
        Ok(buf)
    })
    .await?;
    Ok(Response::new(data))
}

#[tauri::command]
pub async fn fs_read_file(path: String) -> FsResult<Response> {
    let data = blocking(move || fs::read(&path).map_err(|e| FsError::io(e, "open", &path))).await?;
    Ok(Response::new(data))
}

/// A request header the bridge percent-encoded (paths aren't always ASCII).
fn header(request: &Request<'_>, name: &str) -> FsResult<String> {
    let raw = request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .ok_or_else(|| FsError::invalid(&format!("missing {name}"), "write"))?;
    percent_decode_str(raw)
        .decode_utf8()
        .map(|s| s.into_owned())
        .map_err(|_| FsError::invalid(&format!("bad {name}"), "write"))
}

/// Write the request body to the path in the `x-path` header. `x-flag` is
/// Node's write flag (`w` replaces, `a` appends). Like Node, the parent
/// folder must already exist.
#[tauri::command]
pub async fn fs_write_file(request: Request<'_>) -> FsResult<()> {
    let path = header(&request, "x-path")?;
    let flag = header(&request, "x-flag").unwrap_or_else(|_| "w".into());
    let data = match request.body() {
        InvokeBody::Raw(bytes) => bytes.clone(),
        InvokeBody::Json(_) => return Err(FsError::invalid("expected raw bytes", "write")),
    };
    let options = open_options(&flag).ok_or_else(|| FsError::invalid("unsupported write flag", "open"))?;
    blocking(move || {
        use std::io::Write;
        let mut f = options.open(&path).map_err(|e| FsError::io(e, "open", &path))?;
        f.write_all(&data).map_err(|e| FsError::io(e, "write", &path))
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    name: String,
    is_directory: bool,
    is_file: bool,
    is_symbolic_link: bool,
}

#[tauri::command]
pub async fn fs_readdir(path: String) -> FsResult<Vec<DirEntry>> {
    blocking(move || {
        let mut out = Vec::new();
        for entry in fs::read_dir(&path).map_err(|e| FsError::io(e, "scandir", &path))? {
            let entry = entry.map_err(|e| FsError::io(e, "scandir", &path))?;
            let ft = entry.file_type().map_err(|e| FsError::io(e, "scandir", &path))?;
            out.push(DirEntry {
                name: entry.file_name().to_string_lossy().into_owned(),
                is_directory: ft.is_dir(),
                is_file: ft.is_file(),
                is_symbolic_link: ft.is_symlink(),
            });
        }
        Ok(out)
    })
    .await
}

#[tauri::command]
pub async fn fs_mkdir(path: String, recursive: Option<bool>) -> FsResult<()> {
    blocking(move || {
        let result = if recursive.unwrap_or(false) {
            fs::create_dir_all(&path)
        } else {
            fs::create_dir(&path)
        };
        result.map_err(|e| FsError::io(e, "mkdir", &path))
    })
    .await
}

/// Node's `rmdir`: an empty folder, or with `recursive` the whole tree.
#[tauri::command]
pub async fn fs_rmdir(path: String, recursive: Option<bool>) -> FsResult<()> {
    blocking(move || {
        let result = if recursive.unwrap_or(false) {
            fs::remove_dir_all(&path)
        } else {
            fs::remove_dir(&path)
        };
        result.map_err(|e| FsError::io(e, "rmdir", &path))
    })
    .await
}

/// Node's `rm`: a file, or a folder when `recursive`; `force` ignores a
/// missing path.
#[tauri::command]
pub async fn fs_rm(path: String, recursive: Option<bool>, force: Option<bool>) -> FsResult<()> {
    blocking(move || {
        let meta = match fs::symlink_metadata(&path) {
            Ok(m) => m,
            Err(e) if e.kind() == io::ErrorKind::NotFound && force.unwrap_or(false) => return Ok(()),
            Err(e) => return Err(FsError::io(e, "rm", &path)),
        };
        if meta.is_dir() {
            if !recursive.unwrap_or(false) {
                return Err(FsError::new(
                    "ERR_FS_EISDIR",
                    "Path is a directory",
                    "rm",
                    Some(&path),
                ));
            }
            fs::remove_dir_all(&path).map_err(|e| FsError::io(e, "rm", &path))
        } else {
            fs::remove_file(&path).map_err(|e| FsError::io(e, "rm", &path))
        }
    })
    .await
}

fn ms(t: io::Result<SystemTime>) -> f64 {
    t.ok()
        .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatInfo {
    dev: u64,
    ino: u64,
    mode: u32,
    nlink: u64,
    uid: u32,
    gid: u32,
    size: u64,
    blksize: u64,
    blocks: u64,
    atime_ms: f64,
    mtime_ms: f64,
    ctime_ms: f64,
    birthtime_ms: f64,
    is_directory: bool,
    is_file: bool,
    is_symbolic_link: bool,
}

pub const S_IFREG: u32 = 0o100000;
pub const S_IFDIR: u32 = 0o040000;
pub const S_IFLNK: u32 = 0o120000;

#[cfg(unix)]
fn platform_stat(meta: &fs::Metadata, s: &mut StatInfo) {
    use std::os::unix::fs::MetadataExt;
    s.dev = meta.dev();
    s.ino = meta.ino();
    s.mode = meta.mode();
    s.nlink = meta.nlink();
    s.uid = meta.uid();
    s.gid = meta.gid();
    s.blksize = meta.blksize();
    s.blocks = meta.blocks();
    s.ctime_ms = meta.ctime() as f64 * 1000.0 + meta.ctime_nsec() as f64 / 1e6;
}

/// Windows has no Unix mode; Node synthesises one from the file type and the
/// read-only attribute, so do the same.
#[cfg(not(unix))]
fn platform_stat(meta: &fs::Metadata, s: &mut StatInfo) {
    let kind = if meta.file_type().is_symlink() {
        S_IFLNK
    } else if meta.is_dir() {
        S_IFDIR
    } else {
        S_IFREG
    };
    let perms = if meta.permissions().readonly() { 0o444 } else { 0o666 };
    let exec = if meta.is_dir() { 0o111 } else { 0 };
    s.mode = kind | perms | exec;
    s.blksize = 4096;
    s.blocks = meta.len().div_ceil(512);
}

pub fn stat_info(meta: &fs::Metadata) -> StatInfo {
    let mtime_ms = ms(meta.modified());
    let mut s = StatInfo {
        dev: 0,
        ino: 0,
        mode: 0,
        nlink: 1,
        uid: 0,
        gid: 0,
        size: meta.len(),
        blksize: 0,
        blocks: 0,
        atime_ms: ms(meta.accessed()),
        mtime_ms,
        ctime_ms: mtime_ms,
        birthtime_ms: ms(meta.created()),
        is_directory: meta.is_dir(),
        is_file: meta.is_file(),
        is_symbolic_link: meta.file_type().is_symlink(),
    };
    platform_stat(meta, &mut s);
    s
}

#[tauri::command]
pub async fn fs_stat(path: String) -> FsResult<StatInfo> {
    blocking(move || {
        let meta = fs::metadata(&path).map_err(|e| FsError::io(e, "stat", &path))?;
        Ok(stat_info(&meta))
    })
    .await
}

/// Node's `access`: bit 2 (`W_OK`) also checks the file isn't read-only.
#[tauri::command]
pub async fn fs_access(path: String, mode: Option<u32>) -> FsResult<()> {
    blocking(move || {
        let meta = fs::metadata(&path).map_err(|e| FsError::io(e, "access", &path))?;
        if mode.unwrap_or(0) & 2 != 0 && meta.permissions().readonly() {
            return Err(FsError::new("EACCES", "permission denied", "access", Some(&path)));
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn fs_exists(path: String) -> FsResult<bool> {
    blocking(move || Ok(Path::new(&path).exists())).await
}

#[tauri::command]
pub async fn fs_unlink(path: String) -> FsResult<()> {
    blocking(move || fs::remove_file(&path).map_err(|e| FsError::io(e, "unlink", &path))).await
}

#[tauri::command]
pub async fn fs_rename(from: String, to: String) -> FsResult<()> {
    blocking(move || fs::rename(&from, &to).map_err(|e| FsError::io(e, "rename", &from))).await
}

#[tauri::command]
pub async fn fs_copy_file(from: String, to: String) -> FsResult<()> {
    blocking(move || {
        fs::copy(&from, &to)
            .map(|_| ())
            .map_err(|e| FsError::io(e, "copyfile", &from))
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_flags_follow_node() {
        assert!(open_options("r").is_some());
        assert!(open_options("r+").is_some());
        assert!(open_options("rs+").is_some());
        assert!(open_options("wx").is_some());
        assert!(open_options("ax+").is_some());
        assert!(open_options("rx").is_none());
        assert!(open_options("q").is_none());
    }

    #[test]
    fn errors_carry_node_codes() {
        let dir = std::env::temp_dir().join(format!("kotorjs-fs-test-{}", std::process::id()));
        let missing = dir.join("nope.bin");
        let e = fs::read(&missing).unwrap_err();
        assert_eq!(io_error_code(&e).0, "ENOENT");

        fs::create_dir_all(&dir).unwrap();
        let e = fs::create_dir(&dir).unwrap_err();
        assert_eq!(io_error_code(&e).0, "EEXIST");

        let err = FsError::io(e, "mkdir", "x");
        assert_eq!(err.message, "EEXIST: file already exists, mkdir 'x'");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn exclusive_write_refuses_an_existing_file() {
        let dir = std::env::temp_dir().join(format!("kotorjs-fs-excl-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("a.txt");
        fs::write(&file, b"1").unwrap();
        let e = open_options("wx").unwrap().open(&file).unwrap_err();
        assert_eq!(io_error_code(&e).0, "EEXIST");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn stat_mode_marks_folders() {
        let meta = fs::metadata(std::env::temp_dir()).unwrap();
        let s = stat_info(&meta);
        assert_eq!(s.mode & 0o170000, S_IFDIR);
        assert!(s.is_directory);
    }
}
