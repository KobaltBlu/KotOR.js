import { contextBridge, ipcRenderer } from "electron";
import * as fs from "fs";

/**
 * The bridge between the app's pages and the desktop. Like any installed
 * program, the app reads and writes wherever the user points it (game
 * installs, saves, mod projects), so the file-system API is broad. What keeps
 * it from outside code is who gets it: only the app's own bundled pages
 * (`file:` URLs, which the content security policy and the main process's
 * navigation guard keep to local app code) see these APIs. Embedded web
 * frames never run this preload, and a remote page gets nothing.
 */
const isAppPage = window.location.protocol === "file:";

/** Plain-object copy of fs.Stats; class instances lose their methods crossing the bridge. */
function serializeStats(stats: fs.Stats) {
  return {
    dev: stats.dev, ino: stats.ino, mode: stats.mode,
    nlink: stats.nlink, uid: stats.uid, gid: stats.gid,
    size: stats.size, blksize: stats.blksize, blocks: stats.blocks,
    atimeMs: stats.atimeMs, mtimeMs: stats.mtimeMs,
    ctimeMs: stats.ctimeMs, birthtimeMs: stats.birthtimeMs,
    atime: stats.atime, mtime: stats.mtime,
    ctime: stats.ctime, birthtime: stats.birthtime,
    // methods re-exposed as new closures
    isDirectory: () => stats.isDirectory(),
    isFile: () => stats.isFile(),
    isSymbolicLink: () => stats.isSymbolicLink(),
    isBlockDevice: () => stats.isBlockDevice(),
    isCharacterDevice: () => stats.isCharacterDevice(),
    isFIFO: () => stats.isFIFO(),
    isSocket: () => stats.isSocket(),
  };
}

/** Plain-object copy of a directory entry (withFileTypes); plain names pass through. */
function serializeDirent(file: string | fs.Dirent) {
  if (typeof file === "string") return file;
  return {
    name: file.name,
    isDirectory: () => file.isDirectory(),
    isFile: () => file.isFile(),
    isSymbolicLink: () => file.isSymbolicLink(),
    isBlockDevice: () => file.isBlockDevice(),
    isCharacterDevice: () => file.isCharacterDevice(),
    isFIFO: () => file.isFIFO(),
    isSocket: () => file.isSocket(),
  };
}

const anyFs = fs as any;

const fileSystem = {
  open: (...args: any[]) => anyFs.open(...args),
  close: (...args: any[]) => anyFs.close(...args),
  read: (...args: any[]) => anyFs.read(...args),
  readFile: (...args: any[]) => anyFs.readFile(...args),
  readFileSync: (...args: any[]) => anyFs.readFileSync(...args),
  writeFile: (...args: any[]) => anyFs.writeFile(...args),
  writeFileSync: (...args: any[]) => anyFs.writeFileSync(...args),
  createReadStream: (...args: any[]) => anyFs.createReadStream(...args),
  createWriteStream: (...args: any[]) => anyFs.createWriteStream(...args),
  readdir: (path: string, options: any, callback?: Function) => {
    const cb = typeof options === "function" ? options : callback;
    const opts = typeof options === "function" ? {} : options;
    anyFs.readdir(path, opts, (err: any, files: any[]) => {
      if (err) { cb(err, null); return; }
      cb(null, files.map(serializeDirent));
    });
  },
  mkdir: (...args: any[]) => anyFs.mkdir(...args),
  mkdirSync: (...args: any[]) => anyFs.mkdirSync(...args),
  rmdir: (...args: any[]) => anyFs.rmdir(...args),
  rmdirSync: (...args: any[]) => anyFs.rmdirSync(...args),
  rm: (...args: any[]) => anyFs.rm(...args),
  unlink: (...args: any[]) => anyFs.unlink(...args),
  rename: (...args: any[]) => anyFs.rename(...args),
  copyFile: (...args: any[]) => anyFs.copyFile(...args),
  access: (...args: any[]) => anyFs.access(...args),
  stat: (path: string, callback: Function) => {
    fs.stat(path, (err, stats) => {
      if (err) { callback(err, null); return; }
      callback(null, serializeStats(stats));
    });
  },
  statSync: (path: string) => serializeStats(fs.statSync(path)),
  exists: (...args: any[]) => anyFs.exists(...args),
  existsSync: (path: string) => fs.existsSync(path),
  constants: fs.constants,
  promises: {
    readFile: (...args: any[]) => (fs.promises.readFile as any)(...args),
    writeFile: (...args: any[]) => (fs.promises.writeFile as any)(...args),
    mkdir: (...args: any[]) => (fs.promises.mkdir as any)(...args),
    readdir: async (path: string, options?: any) => {
      const files = await fs.promises.readdir(path, options);
      return (files as (string | fs.Dirent)[]).map(serializeDirent);
    },
    stat: async (path: string) => serializeStats(await fs.promises.stat(path)),
    rm: (...args: any[]) => (fs.promises.rm as any)(...args),
    rmdir: (...args: any[]) => (fs.promises.rmdir as any)(...args),
    unlink: (...args: any[]) => (fs.promises.unlink as any)(...args),
    realpath: (path: string) => fs.promises.realpath(path),
    rename: (...args: any[]) => (fs.promises.rename as any)(...args),
    copyFile: (...args: any[]) => (fs.promises.copyFile as any)(...args),
    access: (...args: any[]) => (fs.promises.access as any)(...args),
  },
};

const dialogs = {
  /** The chosen folder, or undefined when the dialog is cancelled. */
  locateDirectoryDialog: (profile: any) => ipcRenderer.invoke('locate-game-directory', profile),
  showOpenDialog: (...args: any[]) => ipcRenderer.invoke('open-file-dialog', args),
  showSaveDialog: (...args: any[]) => ipcRenderer.invoke('save-file-dialog', args),
};

const desktop = {
  isMac: () => process.platform === 'darwin',
  minimize: (profile: any) => ipcRenderer.invoke('win-minimize', profile),
  maximize: (profile: any) => ipcRenderer.invoke('win-maximize', profile),
  close: () => ipcRenderer.invoke('win-close'),
  /** The chosen folder, or undefined when the dialog is cancelled. */
  locate_game_directory: (profile: any) => ipcRenderer.invoke('locate-game-directory', profile),
  launchProfile: (profile: any) => {
    ipcRenderer.send('launch_profile', profile);
  },
  /** Opens web and mail links in the user's default app; other links are refused. */
  openExternal: (src: string) => ipcRenderer.invoke('open-external', src),
};

/** Hosting a multiplayer game on the local network; see LanServer. */
const lanGames = {
  listen: async (port: number, events: Record<'opened' | 'message' | 'sent' | 'closed', (...args: any[]) => void>) => {
    for (const name of ['opened', 'message', 'sent', 'closed'] as const) {
      ipcRenderer.removeAllListeners(`lan-${name}`);
      ipcRenderer.on(`lan-${name}`, (_event, ...args) => events[name](...args));
    }
    return ipcRenderer.invoke('lan-listen', port);
  },
  send: (link: number, data: Uint8Array) => ipcRenderer.send('lan-send', link, data),
  close: (link: number) => ipcRenderer.send('lan-close', link),
  stop: () => ipcRenderer.send('lan-stop'),
};

if (isAppPage) {
  contextBridge.exposeInMainWorld('lanGames', lanGames);
  contextBridge.exposeInMainWorld('dialog', dialogs);
  contextBridge.exposeInMainWorld('fs', fileSystem);
  contextBridge.exposeInMainWorld('electron', desktop);
} else {
  console.warn('KotOR.js desktop bridge withheld from', window.location.href);
}
