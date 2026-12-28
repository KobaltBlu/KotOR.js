/**
 * The desktop bridge for the Tauri shell: the same `window.fs`,
 * `window.dialog` and `window.electron` objects the Electron preload
 * (src/apps/electron/preload.ts) gives the app's pages, backed by the
 * shell's Rust commands. Keep the two in step.
 *
 * Runs before any page script, in every window's top frame. Embedded frames
 * never get it, and a page that isn't one of the app's own gets nothing.
 */
(function () {
  'use strict';

  // A window keeps the bridge it already has (see the popup case below).
  if (window.__KOTOR_DESKTOP__) return;

  var loc = window.location;
  var APP_ORIGIN = /^(https?:\/\/tauri\.localhost|tauri:\/\/localhost)$/;
  /**
   * A window an app page opens (the debugger) starts on about:blank with
   * the app's origin, and the browser keeps that same window object when it
   * moves on to the page, without running this script again. So the bridge
   * goes in now, on the blank page, if it belongs to the app.
   */
  var isAppPopup = loc.href === 'about:blank' && APP_ORIGIN.test(String(window.origin));
  var isAppPage = isAppPopup ||
    (loc.protocol === 'tauri:' && loc.hostname === 'localhost') ||
    (/^https?:$/.test(loc.protocol) && loc.hostname === 'tauri.localhost');
  if (!isAppPage) {
    if (loc.href !== 'about:blank') console.warn('KotOR.js desktop bridge withheld from', loc.href);
    return;
  }

  var PLATFORM = window.__KOTOR_DESKTOP_PLATFORM__ || '';

  function invoke(cmd, args, options) {
    var core = window.__TAURI__ && window.__TAURI__.core;
    var call = core ? core.invoke : window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke;
    if (typeof call !== 'function') return Promise.reject(new Error('Desktop bridge unavailable'));
    var result = call(cmd, args || {}, options);
    if (CHANGES_FILES.test(cmd)) {
      fileWork++;
      var done = function () { fileWork--; };
      result.then(done, done);
    }
    return result;
  }

  /** Reading goes on in the background for a long time and may be cut off. */
  var CHANGES_FILES = /^fs_(write_file|copy_file|rename|mkdir|rmdir|rm|unlink)$/;

  /** Changes to files the shell has not answered yet. */
  var fileWork = 0;

  /** Resolves once no file has been changing for a moment, or after so many checks. */
  function filesSettled(most) {
    return new Promise(function (resolve) {
      var checks = 0, quiet = 0;
      (function check() {
        quiet = fileWork ? 0 : quiet + 1;
        if (quiet > 2 || ++checks > most) resolve();
        else setTimeout(check, 50);
      })();
    });
  }

  /** A Node-style error (`err.code === 'ENOENT'`) from a command failure. */
  function toError(e) {
    if (e instanceof Error) return e;
    if (e && typeof e === 'object') {
      var err = new Error(e.message || String(e.code));
      if (e.code) err.code = e.code;
      if (e.syscall) err.syscall = e.syscall;
      if (e.path != null) err.path = e.path;
      return err;
    }
    return new Error(String(e));
  }

  function rejectAsError(e) { return Promise.reject(toError(e)); }

  /** `fn(path, options?, callback)` → options and callback, whichever were passed. */
  function split(options, callback) {
    return typeof options === 'function' ? { opts: undefined, cb: options } : { opts: options, cb: callback };
  }

  /** Runs a promise into a Node callback: `cb(err)` or `cb(null, ...values)`. */
  function nodeify(promise, cb, spread) {
    if (typeof cb !== 'function') {
      promise.catch(function () {});
      return;
    }
    promise.then(
      function (v) { spread ? cb.apply(null, [null].concat(v)) : cb(null, v); },
      function (e) { cb(toError(e)); }
    );
  }

  function encodingOf(opts) {
    if (typeof opts === 'string') return opts;
    return opts && opts.encoding ? opts.encoding : null;
  }

  function decode(bytes, encoding) {
    if (!encoding || encoding === 'buffer') return bytes;
    var e = String(encoding).toLowerCase();
    if (e === 'latin1' || e === 'binary' || e === 'ascii') {
      var s = '';
      for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return s;
    }
    if (e === 'base64') {
      return btoa(decode(bytes, 'latin1'));
    }
    if (e === 'hex') {
      return Array.prototype.map.call(bytes, function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
    }
    return new TextDecoder(e === 'utf-8' ? 'utf-8' : e).decode(bytes);
  }

  function toBytes(data, encoding) {
    if (typeof data === 'string') {
      var e = (encoding || 'utf8').toLowerCase();
      if (e === 'base64') data = atob(data), e = 'latin1';
      if (e === 'latin1' || e === 'binary' || e === 'ascii') {
        var out = new Uint8Array(data.length);
        for (var i = 0; i < data.length; i++) out[i] = data.charCodeAt(i) & 0xff;
        return out;
      }
      return new TextEncoder().encode(data);
    }
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    if (Array.isArray(data)) return Uint8Array.from(data);
    return new TextEncoder().encode(String(data));
  }

  function makeStats(s) {
    return {
      dev: s.dev, ino: s.ino, mode: s.mode,
      nlink: s.nlink, uid: s.uid, gid: s.gid,
      size: s.size, blksize: s.blksize, blocks: s.blocks,
      atimeMs: s.atimeMs, mtimeMs: s.mtimeMs,
      ctimeMs: s.ctimeMs, birthtimeMs: s.birthtimeMs,
      atime: new Date(s.atimeMs), mtime: new Date(s.mtimeMs),
      ctime: new Date(s.ctimeMs), birthtime: new Date(s.birthtimeMs),
      isDirectory: function () { return s.isDirectory; },
      isFile: function () { return s.isFile; },
      isSymbolicLink: function () { return s.isSymbolicLink; },
      isBlockDevice: function () { return false; },
      isCharacterDevice: function () { return false; },
      isFIFO: function () { return false; },
      isSocket: function () { return false; }
    };
  }

  function makeDirent(d) {
    return {
      name: d.name,
      isDirectory: function () { return d.isDirectory; },
      isFile: function () { return d.isFile; },
      isSymbolicLink: function () { return d.isSymbolicLink; },
      isBlockDevice: function () { return false; },
      isCharacterDevice: function () { return false; },
      isFIFO: function () { return false; },
      isSocket: function () { return false; }
    };
  }

  /** Numeric open flags as Node defines them on this platform. */
  var constants = PLATFORM === 'windows'
    ? { O_RDONLY: 0, O_WRONLY: 1, O_RDWR: 2, O_APPEND: 8, O_CREAT: 256, O_TRUNC: 512, O_EXCL: 1024 }
    : PLATFORM === 'macos'
      ? { O_RDONLY: 0, O_WRONLY: 1, O_RDWR: 2, O_APPEND: 8, O_CREAT: 512, O_TRUNC: 1024, O_EXCL: 2048 }
      : { O_RDONLY: 0, O_WRONLY: 1, O_RDWR: 2, O_APPEND: 1024, O_CREAT: 64, O_TRUNC: 512, O_EXCL: 128 };
  Object.assign(constants, {
    F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1,
    S_IFMT: 61440, S_IFREG: 32768, S_IFDIR: 16384, S_IFCHR: 8192, S_IFLNK: 40960
  });
  if (PLATFORM !== 'windows') Object.assign(constants, { S_IFBLK: 24576, S_IFIFO: 4096, S_IFSOCK: 49152 });

  function flagString(flags) {
    if (flags == null) return 'r';
    if (typeof flags === 'string') return flags;
    var c = constants;
    var acc = flags & 3;
    var excl = flags & c.O_EXCL ? 'x' : '';
    if (flags & c.O_APPEND) return 'a' + excl + (acc === c.O_RDWR ? '+' : '');
    if (flags & c.O_TRUNC || flags & c.O_CREAT) return 'w' + excl + (acc === c.O_RDWR ? '+' : '');
    return acc === c.O_RDWR ? 'r+' : 'r';
  }

  var p = {
    open: function (path, flags) {
      return invoke('fs_open', { path: String(path), flags: flagString(flags) }).catch(rejectAsError);
    },
    close: function (fd) {
      return invoke('fs_close', { fd: fd }).catch(rejectAsError);
    },
    read: function (fd, buffer, offset, length, position) {
      offset = offset || 0;
      if (length == null) length = buffer.byteLength - offset;
      return invoke('fs_read', { fd: fd, length: length, position: position == null ? null : Number(position) })
        .then(function (ab) {
          var bytes = new Uint8Array(ab);
          new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength).set(bytes, offset);
          return { bytesRead: bytes.length, buffer: buffer };
        }, rejectAsError);
    },
    readFile: function (path, options) {
      return invoke('fs_read_file', { path: String(path) })
        .then(function (ab) { return decode(new Uint8Array(ab), encodingOf(options)); }, rejectAsError);
    },
    writeFile: function (path, data, options) {
      var flag = options && typeof options === 'object' && options.flag ? options.flag : 'w';
      return invoke('fs_write_file', toBytes(data, encodingOf(options)), {
        headers: {
          'x-path': encodeURIComponent(String(path)),
          'x-flag': encodeURIComponent(flag),
          'x-flush': options && options.flush ? '1' : '0'
        }
      }).catch(rejectAsError);
    },
    appendFile: function (path, data, options) {
      var o = typeof options === 'string' ? { encoding: options } : Object.assign({}, options);
      o.flag = o.flag || 'a';
      return p.writeFile(path, data, o);
    },
    readdir: function (path, options) {
      var withTypes = !!(options && options.withFileTypes);
      return invoke('fs_readdir', { path: String(path) }).then(function (entries) {
        return entries.map(function (d) { return withTypes ? makeDirent(d) : d.name; });
      }, rejectAsError);
    },
    mkdir: function (path, options) {
      var recursive = !!(options && typeof options === 'object' && options.recursive);
      return invoke('fs_mkdir', { path: String(path), recursive: recursive })
        .then(function () { return recursive ? String(path) : undefined; }, rejectAsError);
    },
    rmdir: function (path, options) {
      return invoke('fs_rmdir', { path: String(path), recursive: !!(options && options.recursive) }).catch(rejectAsError);
    },
    rm: function (path, options) {
      return invoke('fs_rm', {
        path: String(path),
        recursive: !!(options && options.recursive),
        force: !!(options && options.force)
      }).catch(rejectAsError);
    },
    stat: function (path) {
      return invoke('fs_stat', { path: String(path) }).then(makeStats, rejectAsError);
    },
    access: function (path, mode) {
      return invoke('fs_access', { path: String(path), mode: mode || 0 }).catch(rejectAsError);
    },
    unlink: function (path) {
      return invoke('fs_unlink', { path: String(path) }).catch(rejectAsError);
    },
    realpath: function (path) {
      return invoke('fs_realpath', { path: String(path) }).catch(rejectAsError);
    },
    rename: function (from, to) {
      return invoke('fs_rename', { from: String(from), to: String(to) }).catch(rejectAsError);
    },
    copyFile: function (from, to) {
      return invoke('fs_copy_file', { from: String(from), to: String(to) }).catch(rejectAsError);
    }
  };

  /**
   * Tauri's IPC is asynchronous only, so the `*Sync` calls can't be served.
   * The app's pages use the callback and promise forms; these fail loudly
   * if a synchronous call ever slips back in.
   */
  function noSync(name) {
    return function () {
      throw new Error('fs.' + name + ' is not available in the desktop app; use the callback or promise form');
    };
  }

  var fileSystem = {
    constants: constants,
    promises: p,
    open: function (path, flags, mode, callback) {
      var cb = [flags, mode, callback].filter(function (a) { return typeof a === 'function'; })[0];
      nodeify(p.open(path, typeof flags === 'function' ? undefined : flags), cb);
    },
    close: function (fd, callback) { nodeify(p.close(fd), callback); },
    read: function (fd, buffer, offset, length, position, callback) {
      nodeify(p.read(fd, buffer, offset, length, position).then(function (r) { return [r.bytesRead, r.buffer]; }), callback, true);
    },
    readFile: function (path, options, callback) {
      var a = split(options, callback);
      nodeify(p.readFile(path, a.opts), a.cb);
    },
    writeFile: function (path, data, options, callback) {
      var a = split(options, callback);
      nodeify(p.writeFile(path, data, a.opts).then(function () { return []; }), a.cb, true);
    },
    appendFile: function (path, data, options, callback) {
      var a = split(options, callback);
      nodeify(p.appendFile(path, data, a.opts).then(function () { return []; }), a.cb, true);
    },
    readdir: function (path, options, callback) {
      var a = split(options, callback);
      nodeify(p.readdir(path, a.opts), a.cb);
    },
    mkdir: function (path, options, callback) {
      var a = split(options, callback);
      nodeify(p.mkdir(path, a.opts), a.cb);
    },
    rmdir: function (path, options, callback) {
      var a = split(options, callback);
      nodeify(p.rmdir(path, a.opts).then(function () { return []; }), a.cb, true);
    },
    rm: function (path, options, callback) {
      var a = split(options, callback);
      nodeify(p.rm(path, a.opts).then(function () { return []; }), a.cb, true);
    },
    stat: function (path, options, callback) {
      var a = split(options, callback);
      nodeify(p.stat(path), a.cb);
    },
    access: function (path, mode, callback) {
      var a = split(mode, callback);
      nodeify(p.access(path, a.opts).then(function () { return []; }), a.cb, true);
    },
    exists: function (path, callback) {
      invoke('fs_exists', { path: String(path) }).then(
        function (ok) { callback && callback(!!ok); },
        function () { callback && callback(false); }
      );
    },
    unlink: function (path, callback) { nodeify(p.unlink(path).then(function () { return []; }), callback, true); },
    rename: function (from, to, callback) { nodeify(p.rename(from, to).then(function () { return []; }), callback, true); },
    copyFile: function (from, to, mode, callback) {
      var cb = typeof mode === 'function' ? mode : callback;
      nodeify(p.copyFile(from, to).then(function () { return []; }), cb, true);
    },
    readFileSync: noSync('readFileSync'),
    writeFileSync: noSync('writeFileSync'),
    mkdirSync: noSync('mkdirSync'),
    rmdirSync: noSync('rmdirSync'),
    statSync: noSync('statSync'),
    existsSync: noSync('existsSync'),
    createReadStream: noSync('createReadStream'),
    createWriteStream: noSync('createWriteStream')
  };

  var dialogs = {
    /** The chosen folder, or undefined when the dialog is cancelled. */
    locateDirectoryDialog: function () {
      return invoke('locate_game_directory').then(function (d) { return d || undefined; });
    },
    showOpenDialog: function () {
      return invoke('open_file_dialog', { options: arguments[0] || {} });
    },
    showSaveDialog: function () {
      return invoke('save_file_dialog', { options: arguments[0] || {} });
    }
  };

  var desktop = {
    isMac: function () { return PLATFORM === 'macos'; },
    minimize: function () { return invoke('win_minimize'); },
    maximize: function () { return invoke('win_maximize'); },
    close: function () { return invoke('win_close'); },
    /** The chosen folder, or undefined when the dialog is cancelled. */
    locate_game_directory: function () { return dialogs.locateDirectoryDialog(); },
    launchProfile: function (profile) {
      invoke('launch_profile_command', { profile: JSON.parse(JSON.stringify(profile)) })
        .catch(function (e) { console.error('launchProfile:', e); });
    },
    /** Opens web and mail links in the user's default app; other links are refused. */
    openExternal: function (src) { return invoke('open_external', { url: String(src) }); }
  };

  function expose(name, value) {
    Object.defineProperty(window, name, { value: Object.freeze(value), writable: false, configurable: false });
  }
  expose('fs', fileSystem);
  expose('dialog', dialogs);
  expose('electron', desktop);
  // Tells the pages they run in the desktop app (the Electron shell is
  // recognised by its file: origin instead).
  expose('__KOTOR_DESKTOP__', { shell: 'tauri', platform: PLATFORM });

  /**
   * window.close() would only tear down the page and leave an empty frame
   * behind; close the whole window instead, as Electron does. This also
   * covers the game closing the debugger it opened (`popup.close()`).
   */
  window.close = function () { invoke('win_close'); };

  /**
   * The shell calls this before a game or Forge window closes. Closing it
   * from outside skips the page's own `beforeunload`, which saves settings
   * and says whether work would be lost, so that runs here.
   */
  window.__KOTOR_CLOSING__ = function () {
    invoke('win_closing_heard');
    var leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    // With a question to ask, it should come up soon even while an export writes.
    filesSettled(leaving.defaultPrevented ? 10 : 60).then(function () {
      invoke('win_closing_answer', { unsaved: leaving.defaultPrevented });
    });
  };

  /**
   * The keys Electron's default application menu answers in every window,
   * so they keep working. As there, a key the page uses itself is the
   * page's: Ctrl+W closes a tab in Forge, not the window. macOS gets the system menu from the shell, which
   * already covers close, minimise, quit and full screen there.
   */
  var mac = PLATFORM === 'macos';
  var onKey = function (e) {
    if (e.defaultPrevented) return;
    var mod = mac ? e.metaKey : e.ctrlKey;
    var key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    var act = null;
    if (mod && key === 'r') act = function () { loc.reload(); };
    else if ((mac ? (e.metaKey && e.altKey) : (e.ctrlKey && e.shiftKey)) && key === 'i') act = function () { invoke('win_toggle_devtools'); };
    else if (!mac && key === 'F11' && !mod && !e.altKey) act = function () { invoke('win_toggle_fullscreen'); };
    else if (!mac && mod && !e.shiftKey && !e.altKey && key === 'w') act = function () { invoke('win_close'); };
    else if (!mac && mod && !e.shiftKey && !e.altKey && key === 'm') act = function () { invoke('win_minimize'); };
    if (!act || e.repeat) return;
    e.preventDefault();
    act();
  };
  // Added anew for each key, so it runs after every listener of the page.
  window.addEventListener('keydown', function () {
    window.removeEventListener('keydown', onKey);
    window.addEventListener('keydown', onKey);
  }, true);
})();
