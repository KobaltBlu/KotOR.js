/**
 * @jest-environment node
 *
 * The Tauri shell's bridge (src-tauri/bridge.js) gives the app's pages the
 * same `window.fs`, `window.dialog` and `window.electron` the Electron
 * preload does, on top of the shell's commands. These run the script in a
 * fake window with a recorded `invoke`.
 */
import { describe, expect, it, jest } from "@jest/globals";
import * as fs from "fs";
import * as path from "path";
import * as vm from "vm";

const BRIDGE = fs.readFileSync(path.resolve(__dirname, "../../../../src-tauri/bridge.js"), "utf8");

type Invoke = (cmd: string, args?: any, options?: any) => Promise<any>;

function loadBridge(opts: { href?: string; origin?: string; platform?: string; invoke?: Invoke } = {}) {
  const url = new URL(opts.href ?? "http://tauri.localhost/launcher/index.html");
  const calls: { cmd: string; args: any; options: any }[] = [];
  const handler: Invoke = opts.invoke ?? (async () => undefined);
  const listeners: { type: string; fn: (e: any) => void; capture: boolean }[] = [];
  const win: any = {
    origin: opts.origin ?? (url.href === "about:blank" ? "null" : url.origin),
    location: { protocol: url.protocol, hostname: url.hostname, href: url.href, reload: jest.fn() },
    __KOTOR_DESKTOP_PLATFORM__: opts.platform ?? "windows",
    __TAURI__: {
      core: {
        invoke: (cmd: string, args?: any, options?: any) => {
          calls.push({ cmd, args, options });
          return handler(cmd, args, options);
        },
      },
    },
    addEventListener: (type: string, fn: (e: any) => void, capture = false) => {
      if (!listeners.some((l) => l.type === type && l.fn === fn && l.capture === capture)) listeners.push({ type, fn, capture });
    },
    removeEventListener: (type: string, fn: (e: any) => void, capture = false) => {
      const at = listeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === capture);
      if (at >= 0) listeners.splice(at, 1);
    },
    dispatchEvent: (e: Event) => {
      for (const capture of [true, false]) {
        listeners.filter((l) => l.type === e.type && l.capture === capture).forEach((l) => l.fn(e));
      }
      return !e.defaultPrevented;
    },
    Event, setTimeout,
    console: { warn: jest.fn(), error: jest.fn(), log: jest.fn() },
    TextEncoder, TextDecoder, Uint8Array, ArrayBuffer, Promise, Date, Error, Object, Array, String, JSON,
    btoa: (s: string) => Buffer.from(s, "latin1").toString("base64"),
    atob: (s: string) => Buffer.from(s, "base64").toString("latin1"),
  };
  win.window = win;
  vm.runInNewContext(BRIDGE, win);
  const key = (init: any) => {
    const e: any = { type: "keydown", repeat: false, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, defaultPrevented: false, ...init,
      preventDefault: jest.fn(() => { e.defaultPrevented = true; }) };
    win.dispatchEvent(e);
    return e;
  };
  return { win, calls, key };
}

const cb = <T extends any[]>() => {
  let resolve!: (args: T) => void;
  const done = new Promise<T>((r) => (resolve = r));
  return { fn: (...args: T) => resolve(args), done };
};

describe("bridge exposure", () => {
  it("gives the app's own pages the desktop bridge on every platform origin", () => {
    for (const href of ["http://tauri.localhost/game/index.html", "https://tauri.localhost/forge/index.html", "tauri://localhost/launcher/index.html"]) {
      const { win } = loadBridge({ href });
      expect(typeof win.fs.readFile).toBe("function");
      expect(typeof win.dialog.showOpenDialog).toBe("function");
      expect(typeof win.electron.launchProfile).toBe("function");
      expect(win.__KOTOR_DESKTOP__.shell).toBe("tauri");
    }
  });

  it("withholds it from any other page", () => {
    for (const href of ["https://example.com/", "http://localhost:8080/launcher/", "tauri://evil/x"]) {
      const { win } = loadBridge({ href });
      expect(win.fs).toBeUndefined();
      expect(win.electron).toBeUndefined();
      expect(win.__KOTOR_DESKTOP__).toBeUndefined();
    }
  });

  it("goes into a popup the app opens while it is still blank, so the page it loads keeps it", () => {
    for (const origin of ["http://tauri.localhost", "tauri://localhost"]) {
      const { win } = loadBridge({ href: "about:blank", origin });
      expect(typeof win.fs.readFile).toBe("function");
    }
  });

  it("stays out of blank pages that aren't the app's", () => {
    for (const origin of ["null", "https://example.com"]) {
      const { win } = loadBridge({ href: "about:blank", origin });
      expect(win.fs).toBeUndefined();
    }
  });

  it("installs once, so a second run in the same window is harmless", () => {
    const { win } = loadBridge();
    const fsBefore = win.fs;
    expect(() => vm.runInNewContext(BRIDGE, win)).not.toThrow();
    expect(win.fs).toBe(fsBefore);
  });

  it("reports the platform the way the Electron preload does", () => {
    expect(loadBridge({ platform: "macos" }).win.electron.isMac()).toBe(true);
    expect(loadBridge({ platform: "windows" }).win.electron.isMac()).toBe(false);
  });

  it("can't be replaced by page code", () => {
    const { win } = loadBridge();
    const original = win.fs;
    expect(() => { "use strict"; win.fs = {}; }).toThrow();
    expect(win.fs).toBe(original);
    expect(Object.isFrozen(win.fs)).toBe(true);
  });
});

describe("window.fs", () => {
  it("reads files as bytes, or as text when given an encoding", async () => {
    const bytes = new TextEncoder().encode("héllo");
    const { win } = loadBridge({ invoke: async () => bytes.buffer.slice(0) });
    const raw = cb<[any, any]>();
    win.fs.readFile("C:/x.txt", raw.fn);
    const [err, data] = await raw.done;
    expect(err).toBeNull();
    expect(Array.from(data)).toEqual(Array.from(bytes));
    expect(await win.fs.promises.readFile("C:/x.txt", "utf8")).toBe("héllo");
    expect(await win.fs.promises.readFile("C:/x.txt", { encoding: "utf-8" })).toBe("héllo");
  });

  it("turns command failures into Node errors with a code", async () => {
    const { win } = loadBridge({
      invoke: async () => { throw { code: "ENOENT", message: "ENOENT: no such file or directory, open 'C:/x'", syscall: "open", path: "C:/x" }; },
    });
    const r = cb<[any]>();
    win.fs.readFile("C:/x", r.fn);
    const [err] = await r.done;
    expect(err).toBeInstanceOf(Error);
    expect(err.code).toBe("ENOENT");
    expect(err.path).toBe("C:/x");
    await expect(win.fs.promises.stat("C:/x")).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("sends writes as raw bytes with the path in a header", async () => {
    const { win, calls } = loadBridge();
    const big = new Uint8Array(16);
    big.set([1, 2, 3, 4], 4);
    await win.fs.promises.writeFile("C:/Saves/ä.sav", big.subarray(4, 8));
    await win.fs.promises.writeFile("C:/t.txt", "hi", "utf8");
    const [bin, text] = calls;
    expect(bin.cmd).toBe("fs_write_file");
    expect(Array.from(bin.args)).toEqual([1, 2, 3, 4]);
    expect(decodeURIComponent(bin.options.headers["x-path"])).toBe("C:/Saves/ä.sav");
    expect(bin.options.headers["x-flag"]).toBe("w");
    expect(Array.from(text.args)).toEqual([104, 105]);
  });

  it("asks for the bytes to be on disk only when told to", async () => {
    const { win, calls } = loadBridge();
    await win.fs.promises.writeFile("C:/a", new Uint8Array([1]), { flush: true });
    await win.fs.promises.writeFile("C:/a", new Uint8Array([1]));
    expect(calls.map((c) => c.options.headers["x-flush"])).toEqual(["1", "0"]);
  });

  it("finds the file a link stands for", async () => {
    const { win, calls } = loadBridge({ invoke: async () => "D:/real/a" });
    expect(await win.fs.promises.realpath("C:/a")).toBe("D:/real/a");
    expect(calls[0]).toMatchObject({ cmd: "fs_realpath", args: { path: "C:/a" } });
  });

  it("appends through the write flag", async () => {
    const { win, calls } = loadBridge();
    await win.fs.promises.appendFile("C:/log.txt", "x");
    expect(calls[0].options.headers["x-flag"]).toBe("a");
  });

  it("calls a write callback with no error on success", async () => {
    const { win } = loadBridge();
    const r = cb<any[]>();
    win.fs.writeFile("C:/a", new Uint8Array([1]), r.fn);
    expect(await r.done).toEqual([null]);
  });

  it("fills the caller's buffer on read, at the requested offset", async () => {
    const { win, calls } = loadBridge({ invoke: async () => new Uint8Array([9, 8, 7]).buffer });
    const out = new Uint8Array(6);
    const r = cb<[any, number, Uint8Array]>();
    win.fs.read(5, out, 2, 3, 100, r.fn);
    const [err, bytesRead, buffer] = await r.done;
    expect(err).toBeNull();
    expect(bytesRead).toBe(3);
    expect(buffer).toBe(out);
    expect(Array.from(out)).toEqual([0, 0, 9, 8, 7, 0]);
    expect(calls[0].args).toEqual({ fd: 5, length: 3, position: 100 });
  });

  it("lists folders as names, or as entries with types", async () => {
    const entries = [{ name: "a.bif", isDirectory: false, isFile: true, isSymbolicLink: false }, { name: "data", isDirectory: true, isFile: false, isSymbolicLink: false }];
    const { win } = loadBridge({ invoke: async () => entries });
    expect(await win.fs.promises.readdir("C:/g")).toEqual(["a.bif", "data"]);
    const r = cb<[any, any[]]>();
    win.fs.readdir("C:/g", { withFileTypes: true }, r.fn);
    const [, dirents] = await r.done;
    expect(dirents.map((d) => [d.name, d.isDirectory(), d.isFile()])).toEqual([["a.bif", false, true], ["data", true, false]]);
  });

  it("gives stats with methods, dates and a mode the callers can mask", async () => {
    const { win } = loadBridge({
      invoke: async () => ({ mode: 0o40755, size: 0, atimeMs: 1, mtimeMs: 2000, ctimeMs: 3, birthtimeMs: 4, isDirectory: true, isFile: false, isSymbolicLink: false }),
    });
    const r = cb<[any, any]>();
    win.fs.stat("C:/g", r.fn);
    const [, stats] = await r.done;
    expect(stats.isDirectory()).toBe(true);
    expect(stats.mtime.getTime()).toBe(2000);
    expect((stats.mode & win.fs.constants.S_IFDIR) === win.fs.constants.S_IFDIR).toBe(true);
  });

  it("passes open flags through, translating numeric ones", async () => {
    const { win, calls } = loadBridge({ invoke: async () => 3 });
    const r = cb<[any, number]>();
    win.fs.open("C:/a", r.fn);
    expect(await r.done).toEqual([null, 3]);
    const c = win.fs.constants;
    await win.fs.promises.open("C:/b", c.O_WRONLY | c.O_CREAT | c.O_TRUNC);
    await win.fs.promises.open("C:/c", c.O_RDWR | c.O_APPEND | c.O_CREAT);
    expect(calls.map((x) => x.args.flags)).toEqual(["r", "w", "a+"]);
  });

  it("answers exists with a plain boolean, false on failure", async () => {
    const ok = loadBridge({ invoke: async () => true });
    const r1 = cb<[boolean]>();
    ok.win.fs.exists("C:/a", r1.fn);
    expect(await r1.done).toEqual([true]);
    const bad = loadBridge({ invoke: async () => { throw { code: "EIO" }; } });
    const r2 = cb<[boolean]>();
    bad.win.fs.exists("C:/a", r2.fn);
    expect(await r2.done).toEqual([false]);
  });

  it("refuses synchronous calls loudly instead of returning wrong answers", () => {
    const { win } = loadBridge();
    for (const name of ["existsSync", "readFileSync", "writeFileSync", "mkdirSync", "statSync"]) {
      expect(() => win.fs[name]("C:/a")).toThrow(/not available in the desktop app/);
    }
  });

  it("maps rm, mkdir and access options onto the commands", async () => {
    const { win, calls } = loadBridge();
    await win.fs.promises.rm("C:/d", { recursive: true, force: true });
    await win.fs.promises.mkdir("C:/d/e", { recursive: true });
    await win.fs.promises.access("C:/d", win.fs.constants.W_OK);
    expect(calls.map((c) => [c.cmd, c.args])).toEqual([
      ["fs_rm", { path: "C:/d", recursive: true, force: true }],
      ["fs_mkdir", { path: "C:/d/e", recursive: true }],
      ["fs_access", { path: "C:/d", mode: 2 }],
    ]);
  });
});

describe("window.dialog and window.electron", () => {
  it("forwards Electron dialog options as given", async () => {
    const { win, calls } = loadBridge({ invoke: async () => ({ canceled: true, filePaths: [] }) });
    const opts = { title: "Open", properties: ["openFile"], filters: [{ name: "Models", extensions: ["mdl"] }] };
    expect(await win.dialog.showOpenDialog(opts)).toEqual({ canceled: true, filePaths: [] });
    expect(calls[0]).toMatchObject({ cmd: "open_file_dialog", args: { options: opts } });
  });

  it("answers a cancelled folder pick with undefined", async () => {
    const { win } = loadBridge({ invoke: async () => null });
    expect(await win.electron.locate_game_directory({})).toBeUndefined();
    expect(await win.dialog.locateDirectoryDialog()).toBeUndefined();
  });

  it("launches profiles as plain data", async () => {
    const { win, calls } = loadBridge();
    const profile = { key: "kotor", launch: { path: "game/index.html" }, handle: { toJSON: () => "x" } };
    win.electron.launchProfile(profile);
    expect(calls[0]).toEqual({ cmd: "launch_profile_command", args: { profile: { key: "kotor", launch: { path: "game/index.html" }, handle: "x" } }, options: undefined });
  });

  it("closes the whole window when a page calls window.close()", () => {
    const { win, calls } = loadBridge();
    win.close();
    expect(calls.map((c) => c.cmd)).toEqual(["win_close"]);
  });

  it("leaves a key to the page when the page uses it", () => {
    const { win, calls, key } = loadBridge({ href: "http://tauri.localhost/forge/index.html" });
    key({ key: "w", ctrlKey: true });
    expect(calls.map((c) => c.cmd)).toEqual(["win_close"]);
    const closeTab = (e: any) => e.preventDefault();
    win.addEventListener("keydown", closeTab);
    key({ key: "w", ctrlKey: true });
    expect(calls).toHaveLength(1);
  });

  it("asks the page before its window closes, and answers once its files are written", async () => {
    for (const unsaved of [false, true]) {
      const written = cb<[]>();
      const { win, calls } = loadBridge({ invoke: async (cmd) => {
        if (cmd === "fs_write_file") return written.done;
        if (cmd === "fs_read_file") return new Promise(() => undefined);
      } });
      // Still being read when the window closes, which must not hold it up.
      win.fs.readFile("streamvoice.wav", () => undefined);
      await Promise.resolve();
      calls.length = 0;
      win.addEventListener("beforeunload", (e: any) => {
        win.fs.writeFile("settings.json", "{}", () => undefined);
        if (unsaved) e.preventDefault();
      });
      win.__KOTOR_CLOSING__();
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(calls.map((c) => c.cmd)).toEqual(["win_closing_heard", "fs_write_file"]);
      written.fn();
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(calls.at(-1)).toMatchObject({ cmd: "win_closing_answer", args: { unsaved } });
    }
  });

  it("answers within a second when work would be lost, though files are still being written", async () => {
    const { win, calls } = loadBridge({ invoke: (cmd) => (cmd === "fs_write_file" ? new Promise(() => undefined) : Promise.resolve()) });
    win.fs.writeFile("export.mod", "x", () => undefined);
    win.addEventListener("beforeunload", (e: any) => e.preventDefault());
    win.__KOTOR_CLOSING__();
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(calls.at(-1)).toMatchObject({ cmd: "win_closing_answer", args: { unsaved: true } });
  });

  it("routes window chrome and external links to the shell", async () => {
    const { win, calls } = loadBridge();
    await win.electron.minimize();
    await win.electron.maximize();
    await win.electron.close();
    await win.electron.openExternal("https://discord.gg/x");
    expect(calls.map((c) => c.cmd)).toEqual(["win_minimize", "win_maximize", "win_close", "open_external"]);
  });
});

describe("Electron's default menu keys", () => {
  it("reloads on Ctrl+R and opens devtools on Ctrl+Shift+I", () => {
    const { win, calls, key } = loadBridge();
    const e = key({ key: "r", ctrlKey: true });
    expect(e.preventDefault).toHaveBeenCalled();
    expect(win.location.reload).toHaveBeenCalled();
    key({ key: "I", ctrlKey: true, shiftKey: true });
    expect(calls.map((c) => c.cmd)).toEqual(["win_toggle_devtools"]);
  });

  it("toggles full screen on F11 and closes or minimises on Ctrl+W / Ctrl+M", () => {
    const { calls, key } = loadBridge();
    key({ key: "F11" });
    key({ key: "w", ctrlKey: true });
    key({ key: "m", ctrlKey: true });
    expect(calls.map((c) => c.cmd)).toEqual(["win_toggle_fullscreen", "win_close", "win_minimize"]);
  });

  it("leaves other keys to the page", () => {
    const { calls, key } = loadBridge();
    const e = key({ key: "w" });
    key({ key: "Enter", altKey: true });
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it("uses Cmd on macOS and leaves close and full screen to the system menu", () => {
    const { win, calls, key } = loadBridge({ platform: "macos" });
    key({ key: "r", metaKey: true });
    expect(win.location.reload).toHaveBeenCalled();
    key({ key: "i", metaKey: true, altKey: true });
    key({ key: "w", metaKey: true });
    key({ key: "F11" });
    expect(calls.map((c) => c.cmd)).toEqual(["win_toggle_devtools"]);
  });
});
