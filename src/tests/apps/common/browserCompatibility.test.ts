/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import {
  checkFolderAccess, checkWebGPU, detectBrowser, formatCompatReport, probeSaveStorage,
  runCompatibilityCheck, verdictFor, CompatResult,
} from '@apps/common/compat/browserCompatibility';

const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const EDGE_WIN = CHROME_WIN + ' Edg/143.0.0.0';
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0';
const SAFARI_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.1 Safari/605.1.15';
const ELECTRON = CHROME_WIN.replace('Safari/537.36', 'KotOR.js/3.2.0 Electron/45.1.0 Safari/537.36');

const fakeAdapter = (fallback = false, deviceOk = true) => ({
  info: { vendor: 'nvidia', architecture: 'blackwell', description: '', isFallbackAdapter: fallback },
  features: new Set(['texture-compression-bc', 'timestamp-query']),
  limits: { maxTextureDimension2D: 16384, maxBindGroups: 4 },
  requestDevice: async () => { if(!deviceOk) throw new Error('nope'); return { destroy(){} }; },
});

const fakeIDB = (ok = true) => ({
  open(){
    const req: any = {};
    setTimeout(() => { if(ok){ req.result = { close(){} }; req.onsuccess(); } else { req.error = new Error('denied'); req.onerror(); } }, 0);
    return req;
  },
  deleteDatabase(){},
});

const chromeWindow = () => ({
  showDirectoryPicker: () => {},
  FileSystemHandle: { prototype: { requestPermission(){} } },
  indexedDB: fakeIDB(),
  AudioWorkletNode: class {},
  Element: { prototype: { requestPointerLock(){} } },
  screen: { width: 2560, height: 1440 },
  devicePixelRatio: 1,
  isSecureContext: true,
});

describe('detectBrowser', () => {
  it.each([
    [CHROME_WIN, 'Chrome', '143.0.0.0', 'Windows', true],
    [EDGE_WIN, 'Edge', '143.0.0.0', 'Windows', true],
    [FIREFOX_LINUX, 'Firefox', '146.0', 'Linux', false],
    [SAFARI_MAC, 'Safari', '19.1', 'macOS', false],
    [ELECTRON, 'Electron', '45.1.0', 'Windows', true],
  ])('%#: %s', (ua, name, version, os, chromium) => {
    const b = detectBrowser(ua as string);
    expect(b).toMatchObject({ name, version, os, chromium, mobile: false });
  });

  it('treats a touch Mac as iOS (iPad desktop mode)', () => {
    expect(detectBrowser(SAFARI_MAC, { maxTouchPoints: 5 })).toMatchObject({ os: 'iOS', mobile: true, chromium: false });
  });
});

describe('checks', () => {
  const chrome = detectBrowser(CHROME_WIN);

  it('fails WebGPU without navigator.gpu', async () => {
    const { result, gpu } = await checkWebGPU(chrome, {});
    expect(result.state).toBe('fail');
    expect(gpu).toBeUndefined();
  });

  it('warns on a software (fallback) adapter and records GPU details', async () => {
    const { result, gpu } = await checkWebGPU(chrome, { gpu: { requestAdapter: async () => fakeAdapter(true) } });
    expect(result.state).toBe('warn');
    expect(gpu).toMatchObject({ vendor: 'NVIDIA', architecture: 'Blackwell', fallback: true });
    expect(gpu!.features).toEqual(['texture-compression-bc', 'timestamp-query']);
    expect(gpu!.limits.maxTextureDimension2D).toBe(16384);
  });

  it('fails when the adapter will not start a device', async () => {
    const { result } = await checkWebGPU(chrome, { gpu: { requestAdapter: async () => fakeAdapter(false, false) } });
    expect(result.state).toBe('fail');
  });

  it('explains a missing folder picker per browser', () => {
    expect(checkFolderAccess(detectBrowser(FIREFOX_LINUX), {}).detail).toMatch(/Firefox doesn’t offer a folder picker/);
    expect(checkFolderAccess({ ...chrome, name: 'Brave' }, {}).fix).toMatch(/brave:\/\/flags/);
    expect(checkFolderAccess(chrome, chromeWindow()).state).toBe('pass');
  });

  const firefoxWindow = (opfs = true) => ({
    document: { createElement: () => ({ webkitdirectory: false }) },
    navigator: opfs ? { storage: { getDirectory(){} } } : {},
    FileSystemFileHandle: opfs ? { prototype: { createWritable(){} } } : undefined,
  });

  it('passes read-only folder access with webkitdirectory and writable OPFS', () => {
    const result = checkFolderAccess(detectBrowser(FIREFOX_LINUX), firefoxWindow());
    expect(result.state).toBe('pass');
    expect(result.detail).toMatch(/Read-only mode/);
  });

  it('fails folder access when OPFS cannot hold the saves', () => {
    const result = checkFolderAccess(detectBrowser(FIREFOX_LINUX), firefoxWindow(false));
    expect(result.state).toBe('fail');
    expect(result.detail).toMatch(/turned off or missing/);
  });

  it('says a private window refused the storage, from a real probe', () => {
    const result = checkFolderAccess(detectBrowser(FIREFOX_LINUX), firefoxWindow(), false, { ok: false, error: 'SecurityError' });
    expect(result.state).toBe('fail');
    expect(result.fix).toMatch(/normal \(not private\) window/);
  });

  it('probes the storage when showDirectoryPicker is a stand-in without permission calls', async () => {
    // Seen in Firefox: an extension adds showDirectoryPicker, but nothing else of the API.
    const nav = { userAgent: FIREFOX_LINUX };
    const win = {
      ...firefoxWindow(),
      showDirectoryPicker: () => {},
      indexedDB: fakeIDB(),
      navigator: { storage: { getDirectory: async () => { throw Object.assign(new Error('no'), { name: 'SecurityError' }); } } },
    };
    const report = await runCompatibilityCheck({}, win, nav);
    const folder = report.results.find((r) => r.id === 'folder')!;
    expect(folder.state).toBe('fail');
    expect(folder.fix).toMatch(/normal \(not private\) window/);
  });

  it('names the missing parts of the storage API', () => {
    const result = checkFolderAccess(detectBrowser(FIREFOX_LINUX), firefoxWindow(), false, { ok: false, missing: ['FileSystemFileHandle.createWritable'] });
    expect(result.detail).toMatch(/FileSystemFileHandle\.createWritable/);
  });

  describe('probeSaveStorage', () => {
    const storageWindow = (fail?: Error) => {
      const calls: string[] = [];
      const file = { createWritable: async () => ({ write: async (s: string) => { calls.push('write ' + s); }, close: async () => { calls.push('close'); } }) };
      const dir = { getFileHandle: async () => file };
      const root = {
        getDirectoryHandle: async () => { if(fail) throw fail; return dir; },
        removeEntry: async (name: string) => { calls.push('remove ' + name); },
      };
      return { calls, win: { navigator: { storage: { getDirectory: async () => root } }, FileSystemFileHandle: { prototype: { createWritable(){} } } } };
    };

    it('writes, then cleans up', async () => {
      const { win, calls } = storageWindow();
      expect(await probeSaveStorage(win)).toEqual({ ok: true });
      expect(calls).toEqual(['write ok', 'close', 'remove kotorjs-browser-check']);
    });

    it('reports a refusal by name', async () => {
      const { win } = storageWindow(Object.assign(new Error('Security error when calling GetDirectory'), { name: 'SecurityError' }));
      expect(await probeSaveStorage(win)).toMatchObject({ ok: false, error: 'SecurityError' });
    });

    it('reports missing functions without calling anything', async () => {
      expect(await probeSaveStorage({ navigator: {} })).toEqual({ ok: false, missing: ['navigator.storage.getDirectory', 'FileSystemFileHandle.createWritable'] });
    });
  });

  it('passes Brave in read-only mode when its folder picker is off', () => {
    expect(checkFolderAccess({ ...chrome, name: 'Brave' }, firefoxWindow()).state).toBe('pass');
  });

  it('passes folder access in the desktop app without showDirectoryPicker', () => {
    expect(checkFolderAccess(detectBrowser(ELECTRON), {}, true).state).toBe('pass');
  });
});

describe('verdict', () => {
  const r = (id: any, state: any): CompatResult => ({ id, state, detail: '' });
  it('ignores optional warnings', () => {
    expect(verdictFor([r('webgpu', 'pass'), r('folder', 'pass'), r('storage', 'pass'), r('gamepad', 'warn')])).toBe('ready');
  });
  it('is slow on a required warning and unsupported on a required failure', () => {
    expect(verdictFor([r('webgpu', 'warn'), r('folder', 'pass'), r('storage', 'pass')])).toBe('slow');
    expect(verdictFor([r('webgpu', 'pass'), r('folder', 'fail'), r('storage', 'pass')])).toBe('unsupported');
  });
});

describe('runCompatibilityCheck', () => {
  it('reports ready on a full Chrome and includes the system details', async () => {
    const nav = {
      userAgent: CHROME_WIN, platform: 'Win32', language: 'en-GB', hardwareConcurrency: 16, deviceMemory: 8,
      gpu: { requestAdapter: async () => fakeAdapter() }, getGamepads: (): unknown[] => [],
    };
    const report = await runCompatibilityCheck({ appVersion: '3.2.0', gameKey: 'TSL' }, chromeWindow(), nav);
    expect(report.verdict).toBe('ready');
    const text = formatCompatReport(report);
    expect(text).toContain('Browser: Chrome 143.0.0.0 on Windows (Chromium)');
    expect(text).toContain('GPU: NVIDIA / Blackwell');
    expect(text).toContain('[OK  ] WebGPU graphics');
    expect(text).toContain('KotOR.js: 3.2.0');
    expect(text).toContain('CPU threads: 16');
    expect(text).toContain('GPU features: texture-compression-bc, timestamp-query');
  });

  it('reports unsupported on Firefox with no folder picker', async () => {
    const win: any = chromeWindow();
    delete win.showDirectoryPicker;
    delete win.FileSystemHandle;
    const report = await runCompatibilityCheck({}, win, { userAgent: FIREFOX_LINUX, gpu: { requestAdapter: async () => fakeAdapter() } });
    expect(report.verdict).toBe('unsupported');
    expect(report.results.find((x) => x.id === 'folder')!.state).toBe('fail');
  });

  it('fails storage when IndexedDB is blocked', async () => {
    const win: any = { ...chromeWindow(), indexedDB: fakeIDB(false) };
    const report = await runCompatibilityCheck({}, win, { userAgent: CHROME_WIN, gpu: { requestAdapter: async () => fakeAdapter() } });
    expect(report.results.find((x) => x.id === 'storage')!.state).toBe('fail');
    expect(report.verdict).toBe('unsupported');
  });
});

describe('desktop app (Electron)', () => {
  const electron = detectBrowser(ELECTRON);

  it('gives driver advice instead of Chrome settings when WebGPU is missing', async () => {
    const { result } = await checkWebGPU(electron, {}, true);
    expect(result.state).toBe('fail');
    expect(result.detail).toMatch(/graphics driver/);
    expect(result.fix).toMatch(/High performance/);
    expect(result.fix).not.toMatch(/chrome:\/\/|Chrome or Edge/);
  });

  it('uses Linux driver advice on Linux', async () => {
    const { result } = await checkWebGPU({ ...electron, os: 'Linux' }, { gpu: { requestAdapter: async (): Promise<null> => null } }, true);
    expect(result.fix).toMatch(/Vulkan/);
  });

  it('says "system" rather than "browser" when unsupported', async () => {
    const report = await runCompatibilityCheck({ desktopApp: true }, chromeWindow(), { userAgent: ELECTRON });
    expect(report.desktopApp).toBe(true);
    expect(report.verdict).toBe('unsupported');
    const text = formatCompatReport(report);
    expect(text).toContain('Result: Not supported on this system');
    expect(text).toContain('App: Desktop (Electron)');
    expect(text).not.toMatch(/Chrome or Edge|chrome:\/\//);
  });
});
