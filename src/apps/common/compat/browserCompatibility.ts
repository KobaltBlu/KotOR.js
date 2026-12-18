import { classifyGpu, GpuClassification, probeRenderer, RendererProbe, rendererModel } from "@apps/common/compat/gpuClassify";

/**
 * Startup compatibility check: the same checks as the swkotor.net browser
 * support page, plus a system report the player can copy into a bug report.
 */

export type CompatCheckId = 'webgpu' | 'folder' | 'storage' | 'gpu' | 'audio' | 'pointer' | 'gamepad';
export type CompatState = 'pass' | 'warn' | 'fail';
export type CompatVerdict = 'ready' | 'slow' | 'unsupported';

export interface CompatCheckDef {
  id: CompatCheckId;
  label: string;
  required: boolean;
  why: string;
}

export interface CompatResult {
  id: CompatCheckId;
  state: CompatState;
  detail: string;
  fix?: string;
}

export interface BrowserInfo {
  name: string;
  version: string;
  os: string;
  mobile: boolean;
  chromium: boolean;
}

export interface GpuInfo {
  vendor?: string;
  architecture?: string;
  description?: string;
  device?: string;
  fallback: boolean;
  features: string[];
  limits: Record<string, number>;
  /** Model from WebGL's renderer string; Chromium leaves WebGPU's model fields empty. */
  model?: string;
  renderer?: string;
  classification?: GpuClassification;
}

export interface CompatOptions {
  /** The desktop app picks folders through its own dialog, not showDirectoryPicker. */
  desktopApp?: boolean;
  appVersion?: string;
  gameKey?: string;
}

export interface CompatReport {
  browser: BrowserInfo;
  gpu?: GpuInfo;
  results: CompatResult[];
  verdict: CompatVerdict;
  /** Checked inside the desktop app rather than a browser. */
  desktopApp: boolean;
  desktopShell?: 'electron' | 'tauri';
  /** The game is drawing on integrated graphics: the modal offers the switch-GPU guide. */
  integratedGpu: boolean;
  system: Record<string, string>;
  checkedAt: Date;
}

export const COMPAT_CHECKS: CompatCheckDef[] = [
  { id: 'webgpu', label: 'WebGPU graphics', required: true, why: 'Every frame is drawn by the engine’s own WebGPU renderer. There is no WebGL fallback.' },
  { id: 'folder', label: 'Game folder access', required: true, why: 'The game reads KotOR from your own install through the browser’s folder picker. Nothing is uploaded.' },
  { id: 'storage', label: 'Saved settings', required: true, why: 'IndexedDB remembers which folder you picked, so you only choose it once.' },
  { id: 'gpu', label: 'Graphics card', required: false, why: 'Integrated graphics run the game, but a dedicated graphics card runs it much more smoothly.' },
  { id: 'audio', label: 'Environmental audio', required: false, why: 'AudioWorklet runs the EAX-style reverb. Without it, sound plays dry.' },
  { id: 'pointer', label: 'Mouse-look', required: false, why: 'Pointer Lock keeps the cursor inside the game while you turn the camera.' },
  { id: 'gamepad', label: 'Controllers', required: false, why: 'The Gamepad API lets you play with an Xbox, PlayStation or other controller.' },
];

/** The desktop app has no browser to swap, so its failure title talks about the system. */
export function verdictText(verdict: CompatVerdict, desktopApp = false): { title: string; text: string } {
  if(desktopApp && verdict === 'unsupported'){
    return { title: 'Not supported on this system', text: 'Something the game can’t do without is missing. The checks below say what, and how to fix it.' };
  }
  return VERDICT_TEXT[verdict];
}

export const VERDICT_TEXT: Record<CompatVerdict, { title: string; text: string }> = {
  ready: { title: 'Ready to play', text: 'Everything KotOR.js needs is here.' },
  slow: { title: 'It will run, slowly', text: 'The game will start, but WebGPU is running without your graphics card. See the fix below.' },
  unsupported: { title: 'Not supported in this browser', text: 'Something the game can’t do without is missing. The checks below say what, and how to fix it.' },
};

const GPU_VENDORS: Record<string, string> = {
  nvidia: 'NVIDIA', amd: 'AMD', ati: 'AMD', intel: 'Intel', apple: 'Apple',
  qualcomm: 'Qualcomm', arm: 'Arm', microsoft: 'Microsoft',
};

const GPU_LIMITS = ['maxTextureDimension2D', 'maxBufferSize', 'maxStorageBufferBindingSize', 'maxBindGroups', 'maxColorAttachments'];

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function gpuVendorName(vendor?: string): string | undefined {
  if(!vendor) return undefined;
  return GPU_VENDORS[vendor.toLowerCase()] ?? capitalize(vendor);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), ms); }),
  ]).finally(() => clearTimeout(timer));
}

/** Browser, version and OS from the user agent (plus userAgentData where offered). */
export function detectBrowser(ua: string, nav: any = {}): BrowserInfo {
  const match = (re: RegExp) => ua.match(re)?.[1] ?? '';
  const iPadDesktop = /Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1;

  let os = 'Unknown';
  if(/iPhone|iPad|iPod/.test(ua) || iPadDesktop) os = 'iOS';
  else if(/Android/.test(ua)) os = 'Android';
  else if(/CrOS/.test(ua)) os = 'ChromeOS';
  else if(/Windows/.test(ua)) os = 'Windows';
  else if(/Mac OS X|Macintosh/.test(ua)) os = 'macOS';
  else if(/Linux/.test(ua)) os = 'Linux';

  const mobile = nav.userAgentData?.mobile ?? (os === 'iOS' || os === 'Android' || /Mobi/.test(ua));

  let name = 'Unknown';
  let version = '';
  if(/Electron\//.test(ua)) [name, version] = ['Electron', match(/Electron\/([\d.]+)/)];
  else if(/Edg(e|A|iOS)?\//.test(ua)) [name, version] = ['Edge', match(/Edg(?:e|A|iOS)?\/([\d.]+)/)];
  else if(/OPR\/|Opera/.test(ua)) [name, version] = ['Opera', match(/OPR\/([\d.]+)/)];
  else if(/SamsungBrowser\//.test(ua)) [name, version] = ['Samsung Internet', match(/SamsungBrowser\/([\d.]+)/)];
  else if(/Firefox\/|FxiOS\//.test(ua)) [name, version] = ['Firefox', match(/(?:Firefox|FxiOS)\/([\d.]+)/)];
  else if(/Chrome\/|CriOS\//.test(ua)) [name, version] = ['Chrome', match(/(?:Chrome|CriOS)\/([\d.]+)/)];
  else if(/Safari\//.test(ua)) [name, version] = ['Safari', match(/Version\/([\d.]+)/)];

  const chromium = os !== 'iOS' && (
    !!nav.userAgentData?.brands?.some((b: any) => b.brand === 'Chromium') || /Chrome\//.test(ua)
  );

  return { name, version, os, mobile, chromium };
}

async function detectBrave(browser: BrowserInfo, nav: any): Promise<void> {
  if(browser.name !== 'Chrome' || !nav.brave?.isBrave) return;
  try{
    if(await nav.brave.isBrave()) browser.name = 'Brave';
  }catch{ /* not Brave */ }
}

const DESKTOP_GPU_FIX: Record<string, string> = {
  Windows: 'Update your graphics driver from NVIDIA, AMD or Intel. On a laptop with two GPUs, set KotOR.js to “High performance” in Settings › System › Display › Graphics.',
  macOS: 'Update macOS. On a Mac with two GPUs, make sure automatic graphics switching isn’t forcing the integrated GPU.',
  Linux: 'Update your graphics driver and make sure Vulkan works (vulkaninfo should list your GPU). Proprietary NVIDIA drivers and recent Mesa drivers are the most likely to work.',
};

function webgpuFix(browser: BrowserInfo, desktopApp = false): string {
  if(desktopApp){
    return DESKTOP_GPU_FIX[browser.os] ?? 'Update your graphics driver.';
  }
  if(browser.name === 'Chrome' || browser.name === 'Edge'){
    const page = browser.name === 'Edge' ? 'edge' : 'chrome';
    return `Update ${browser.name}, make sure “Use graphics acceleration when available” is on in its System settings, and check ${page}://gpu for “WebGPU: Hardware accelerated”.`;
  }
  return 'Use the latest Chrome or Edge on Windows or macOS.';
}

export async function checkWebGPU(browser: BrowserInfo, nav: any, desktopApp = false, probe?: RendererProbe): Promise<{ result: CompatResult; gpu?: GpuInfo }> {
  const fix = webgpuFix(browser, desktopApp);
  if(!nav.gpu){
    return { result: {
      id: 'webgpu', state: 'fail',
      detail: desktopApp
        ? 'WebGPU is turned off on this system, usually because the graphics driver is missing, out of date or blocked.'
        : 'This browser doesn’t offer WebGPU.',
      fix: desktopApp ? fix : browser.os === 'Linux' && browser.chromium
        ? 'On Linux, WebGPU depends on your browser version and GPU driver. Update the browser and your GPU driver, then check chrome://gpu.'
        : fix,
    } };
  }

  let adapter: any = null;
  try{
    adapter = await withTimeout(nav.gpu.requestAdapter({ powerPreference: 'high-performance' }), 8000);
  }catch{ adapter = null; }
  if(!adapter){
    return { result: { id: 'webgpu', state: 'fail', detail: 'WebGPU is present, but no graphics adapter was available. The GPU or its driver may be blocked.', fix } };
  }

  const info = adapter.info ?? {};
  const limits: Record<string, number> = {};
  for(const key of GPU_LIMITS){
    const value = adapter.limits?.[key];
    if(typeof value === 'number') limits[key] = value;
  }
  const gpu: GpuInfo = {
    vendor: gpuVendorName(info.vendor),
    architecture: info.architecture ? capitalize(info.architecture) : undefined,
    description: info.description || undefined,
    device: info.device || undefined,
    fallback: !!(info.isFallbackAdapter ?? adapter.isFallbackAdapter),
    features: adapter.features ? [...adapter.features].map(String).sort() : [],
    limits,
  };
  gpu.model = rendererModel(probe?.renderer) ?? (info.description || undefined);
  gpu.renderer = probe?.renderer || undefined;
  gpu.classification = classifyGpu({ vendor: info.vendor, architecture: info.architecture, fallback: gpu.fallback }, probe);

  try{
    const device = await withTimeout<any>(adapter.requestDevice(), 8000);
    device?.destroy?.();
  }catch{
    return { gpu, result: { id: 'webgpu', state: 'fail', detail: 'A graphics adapter was found, but it wouldn’t start a WebGPU device.', fix } };
  }

  const name = gpu.model || [gpu.vendor, gpu.architecture].filter(Boolean).join(' · ') || 'your GPU';
  if(gpu.fallback){
    return { gpu, result: { id: 'webgpu', state: 'warn', detail: `WebGPU works, but on a software renderer (${name}), not your graphics card. Expect it to be very slow.`, fix } };
  }
  return { gpu, result: { id: 'webgpu', state: 'pass', detail: `WebGPU device started on ${name}.` } };
}

function hasWebKitDirectory(win: any): boolean {
  try{
    const input = win.document?.createElement?.('input');
    return !!input && 'webkitdirectory' in input;
  }catch{
    return false;
  }
}

/** What happened when the browser's private file storage (where read-only mode keeps saves) was tried for real. */
export type SaveStorageProbe =
  | { ok: true }
  /** Parts of the storage API this browser doesn't expose (turned off, or too old). */
  | { ok: false; missing: string[] }
  /** The browser has the API but refused to use it (private window, site data blocked…). */
  | { ok: false; error: string; message?: string };

/**
 * Open the private file storage, write a file and delete it again. Looking for
 * the functions isn't enough: Firefox private windows have them all and still
 * refuse, and hardened profiles can hide them.
 */
export async function probeSaveStorage(win: any): Promise<SaveStorageProbe> {
  const missing: string[] = [];
  if(typeof win.navigator?.storage?.getDirectory !== 'function') missing.push('navigator.storage.getDirectory');
  if(typeof win.FileSystemFileHandle?.prototype?.createWritable !== 'function') missing.push('FileSystemFileHandle.createWritable');
  if(missing.length) return { ok: false, missing };
  const dirName = 'kotorjs-browser-check';
  try{
    const root = await withTimeout<any>(win.navigator.storage.getDirectory(), 5000);
    const dir = await root.getDirectoryHandle(dirName, { create: true });
    const file = await dir.getFileHandle('probe.txt', { create: true });
    const writable = await file.createWritable();
    await writable.write('ok');
    await writable.close();
    await root.removeEntry(dirName, { recursive: true });
    return { ok: true };
  }catch(e){
    const error = e as { name?: string; message?: string };
    return { ok: false, error: String(error?.name || 'Error'), message: error?.message };
  }
}

export function checkFolderAccess(browser: BrowserInfo, win: any, desktopApp = false, saveStorage?: SaveStorageProbe): CompatResult {
  if(desktopApp){
    return { id: 'folder', state: 'pass', detail: 'The desktop app opens your game folder through the system folder dialog.' };
  }
  const picker = typeof win.showDirectoryPicker === 'function';
  const permission = typeof win.FileSystemHandle?.prototype?.requestPermission === 'function';
  if(picker && permission){
    return { id: 'folder', state: 'pass', detail: 'The folder picker is available, with read and write permission. You can also choose read-only access.' };
  }
  if(browser.mobile){
    return { id: 'folder', state: 'fail', detail: 'Phone and tablet browsers don’t offer a folder picker.', fix: 'Play on a Windows, macOS or Linux computer with Firefox, Chrome or Edge.' };
  }
  // Read-only mode: <input webkitdirectory> for the game files, OPFS for saves.
  const webkitDirectory = hasWebKitDirectory(win);
  // Without a probe (tests, older callers), judge by the functions alone.
  const storage: SaveStorageProbe = saveStorage ?? (
    typeof win.navigator?.storage?.getDirectory === 'function' && typeof win.FileSystemFileHandle?.prototype?.createWritable === 'function'
      ? { ok: true }
      : { ok: false, missing: ['navigator.storage.getDirectory or FileSystemFileHandle.createWritable'] }
  );
  if(webkitDirectory && storage.ok){
    return { id: 'folder', state: 'pass', detail: 'Read-only mode: the game reads your install folder and keeps saves in this browser’s storage. You choose the folder again each session.' };
  }
  if(webkitDirectory && storage.ok === false){
    const who = browser.name === 'Unknown' ? 'This browser' : browser.name;
    if('missing' in storage){
      return {
        id: 'folder', state: 'fail',
        detail: `${who} can open your game folder, but its private file storage (OPFS), where saves are kept, is turned off or missing (${storage.missing.join(', ')}).`,
        fix: 'A privacy setting, extension or hardened browser profile may have turned it off; try a fresh profile with extensions disabled. Or update the browser, or use Chrome or Edge.',
      };
    }
    if(storage.error === 'SecurityError'){
      return {
        id: 'folder', state: 'fail',
        detail: `${who} can open your game folder, but refused to open its private file storage (OPFS), where saves are kept. Browsers do this in private windows and when site data is blocked.`,
        fix: 'Use a normal (not private) window, and allow cookies and site data for this site.',
      };
    }
    return {
      id: 'folder', state: 'fail',
      detail: `${who} can open your game folder, but its private file storage (OPFS), where saves are kept, failed: ${storage.error}${storage.message ? ` (${storage.message})` : ''}.`,
      fix: 'Check that the disk isn’t full and site data is allowed for this site, then reload. If it keeps happening, copy the report and open a GitHub issue.',
    };
  }
  if(browser.name === 'Brave'){
    return { id: 'folder', state: 'fail', detail: 'Brave turns the folder picker off by default.', fix: 'Open brave://flags, enable “File System Access API”, and relaunch Brave. Or use Firefox, Chrome or Edge.' };
  }
  return {
    id: 'folder', state: 'fail',
    detail: picker
      ? 'The folder picker is here, but the browser can’t grant read and write permission on a folder.'
      : `${browser.name === 'Unknown' ? 'This browser' : browser.name} doesn’t offer a folder picker.`,
    fix: browser.name === 'Chrome' || browser.name === 'Edge'
      ? 'Update the browser. If it’s up to date, a work or school policy or an extension may have turned the folder picker off; try a personal profile with extensions disabled.'
      : 'Use Firefox, Chrome or Edge on desktop.',
  };
}

export async function checkStorage(win: any, desktopApp = false): Promise<CompatResult> {
  const idb = win.indexedDB;
  const desktopFix = 'Restart KotOR.js. If it keeps happening, copy the report and open a GitHub issue.';
  if(!idb){
    return { id: 'storage', state: 'fail', detail: 'IndexedDB is not available.', fix: desktopApp ? desktopFix : 'Turn off any setting or extension that blocks site storage.' };
  }
  const name = 'kotorjs-browser-check';
  try{
    await withTimeout(new Promise<void>((resolve, reject) => {
      const req = idb.open(name);
      req.onsuccess = () => { req.result.close(); idb.deleteDatabase(name); resolve(); };
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('blocked'));
    }), 4000);
    return { id: 'storage', state: 'pass', detail: 'IndexedDB opened and closed normally.' };
  }catch{
    return { id: 'storage', state: 'fail', detail: 'IndexedDB is blocked, so the game couldn’t remember your folder.', fix: desktopApp ? desktopFix : 'Allow site data for this site, or leave private browsing.' };
  }
}

export function checkOptional(id: 'audio' | 'pointer' | 'gamepad', win: any, nav: any): CompatResult {
  if(id === 'audio'){
    return 'AudioWorkletNode' in win
      ? { id, state: 'pass', detail: 'AudioWorklet is available.' }
      : { id, state: 'warn', detail: 'No AudioWorklet: the game plays without environmental reverb.' };
  }
  if(id === 'pointer'){
    return typeof win.Element?.prototype?.requestPointerLock === 'function'
      ? { id, state: 'pass', detail: 'Pointer Lock is available.' }
      : { id, state: 'warn', detail: 'No Pointer Lock: the camera turns only while you drag.' };
  }
  return typeof nav.getGamepads === 'function'
    ? { id, state: 'pass', detail: 'The Gamepad API is available. Press a button on a controller to connect it.' }
    : { id, state: 'warn', detail: 'No Gamepad API: keyboard and mouse only.' };
}

const KIND_LABEL: Record<string, string> = {
  discrete: 'dedicated graphics card',
  integrated: 'integrated graphics',
  unified: 'Apple’s built-in GPU',
  software: 'software renderer',
};

/** Which GPU the game is drawing on; only integrated graphics warns. */
export function checkGpuKind(gpu?: GpuInfo): CompatResult {
  const c = gpu?.classification;
  const name = gpu?.model || [gpu?.vendor, gpu?.architecture].filter(Boolean).join(' · ');
  if(!gpu || !c || c.kind === 'unknown'){
    return { id: 'gpu', state: 'pass', detail: name ? `Drawing on ${name}. The browser didn’t say whether it is integrated or dedicated.` : 'The browser didn’t say which GPU is in use.' };
  }
  const likely = c.confidence === 'likely' ? 'probably ' : '';
  const detail = `Drawing on ${name || 'your GPU'}, ${likely}${c.kind === 'software' ? 'a' : 'the'} ${KIND_LABEL[c.kind]}.`;
  if(c.kind === 'integrated') return { id: 'gpu', state: 'warn', detail, fix: 'If this computer also has a graphics card, follow the steps below to switch to it.' };
  if(c.kind === 'software') return { id: 'gpu', state: 'warn', detail: `${detail} See WebGPU graphics above.` };
  return { id: 'gpu', state: 'pass', detail };
}

/** Only the required checks decide the verdict; optional ones are reported. */
export function verdictFor(results: CompatResult[]): CompatVerdict {
  const required = COMPAT_CHECKS.filter((c) => c.required).map((c) => results.find((r) => r.id === c.id));
  if(required.some((r) => r?.state === 'fail')) return 'unsupported';
  if(required.some((r) => r?.state === 'warn')) return 'slow';
  return 'ready';
}

async function systemInfo(nav: any, win: any, options: CompatOptions): Promise<Record<string, string>> {
  const info: Record<string, string> = {};
  if(options.appVersion) info['KotOR.js'] = options.appVersion;
  if(options.gameKey) info['Game'] = options.gameKey;
  const shell = win?.__KOTOR_DESKTOP__?.shell === 'tauri' ? 'Tauri' : 'Electron';
  info['App'] = options.desktopApp ? `Desktop (${shell})` : 'Browser';
  info['User agent'] = nav.userAgent ?? '';
  const uad = nav.userAgentData;
  if(uad?.getHighEntropyValues){
    try{
      const hi = await withTimeout<any>(uad.getHighEntropyValues(['platformVersion', 'architecture', 'bitness', 'fullVersionList', 'model']), 2000);
      if(hi.fullVersionList?.length) info['Brands'] = hi.fullVersionList.map((b: any) => `${b.brand} ${b.version}`).join(', ');
      if(hi.platformVersion) info['Platform version'] = `${uad.platform ?? ''} ${hi.platformVersion}`.trim();
      if(hi.architecture) info['CPU architecture'] = `${hi.architecture}${hi.bitness ? ` (${hi.bitness}-bit)` : ''}`;
      if(hi.model) info['Device model'] = hi.model;
    }catch{ /* not offered */ }
  }
  if(nav.platform) info['Platform'] = nav.platform;
  if(nav.language) info['Language'] = nav.language;
  if(nav.hardwareConcurrency) info['CPU threads'] = String(nav.hardwareConcurrency);
  if(nav.deviceMemory) info['Device memory'] = `${nav.deviceMemory} GB (approx.)`;
  if(win.screen) info['Screen'] = `${win.screen.width}×${win.screen.height} @ ${win.devicePixelRatio ?? 1}x`;
  if(win.innerWidth) info['Window'] = `${win.innerWidth}×${win.innerHeight}`;
  info['Secure context'] = String(!!win.isSecureContext);
  info['Cross-origin isolated'] = String(!!win.crossOriginIsolated);
  return info;
}

export async function runCompatibilityCheck(options: CompatOptions = {}, win: any = globalThis, nav: any = (globalThis as any).navigator ?? {}): Promise<CompatReport> {
  const browser = detectBrowser(nav.userAgent ?? '', nav);
  await detectBrave(browser, nav);
  const probe = probeRenderer(win);
  // Read-only mode keeps saves in the private file storage; browsers without the full native
  // picker (picker plus permission calls, as checkFolderAccess requires) rely on it.
  const fullPicker = typeof win.showDirectoryPicker === 'function' &&
    typeof win.FileSystemHandle?.prototype?.requestPermission === 'function';
  const needsSaveStorage = !options.desktopApp && !fullPicker;
  const [webgpu, storage, system, saveStorage] = await Promise.all([
    checkWebGPU(browser, nav, !!options.desktopApp, probe),
    checkStorage(win, !!options.desktopApp),
    systemInfo(nav, win, options),
    needsSaveStorage ? probeSaveStorage(win) : Promise.resolve(undefined),
  ]);
  const byId: Record<CompatCheckId, CompatResult> = {
    webgpu: webgpu.result,
    folder: checkFolderAccess(browser, win, options.desktopApp, saveStorage),
    storage,
    gpu: checkGpuKind(webgpu.gpu),
    audio: checkOptional('audio', win, nav),
    pointer: checkOptional('pointer', win, nav),
    gamepad: checkOptional('gamepad', win, nav),
  };
  const results = COMPAT_CHECKS.map((c) => byId[c.id]);
  const desktopShell = options.desktopApp ? (win?.__KOTOR_DESKTOP__?.shell === 'tauri' ? 'tauri' : 'electron') : undefined;
  return {
    browser, gpu: webgpu.gpu, results, verdict: verdictFor(results),
    desktopApp: !!options.desktopApp, desktopShell,
    integratedGpu: webgpu.gpu?.classification?.kind === 'integrated',
    system, checkedAt: new Date(),
  };
}

export function describeBrowser(b: BrowserInfo): string {
  const name = b.name === 'Unknown' ? 'Unknown browser' : `${b.name}${b.version ? ` ${b.version}` : ''}`;
  return `${name} on ${b.os === 'Unknown' ? 'an unknown system' : b.os}`;
}

export function describeGpu(gpu?: GpuInfo): string {
  if(!gpu) return 'No WebGPU adapter';
  const name = gpu.model || [gpu.vendor, gpu.architecture, gpu.description].filter(Boolean).join(' / ') || 'Unnamed adapter';
  if(gpu.fallback) return `${name} (software fallback)`;
  const c = gpu.classification;
  if(c && c.kind !== 'unknown' && c.kind !== 'software'){
    return `${name} (${c.confidence === 'likely' ? 'probably ' : ''}${KIND_LABEL[c.kind]})`;
  }
  return name;
}

/** Plain-text report for bug reports and the console. */
export function formatCompatReport(report: CompatReport): string {
  const tag: Record<CompatState, string> = { pass: 'OK  ', warn: 'WARN', fail: 'FAIL' };
  const lines = [
    `KotOR.js compatibility check (${report.checkedAt.toISOString()})`,
    `Browser: ${describeBrowser(report.browser)}${report.browser.chromium ? ' (Chromium)' : ''}${report.browser.mobile ? ' (mobile)' : ''}`,
    `GPU: ${describeGpu(report.gpu)}`,
    `Result: ${verdictText(report.verdict, report.desktopApp).title}`,
    '',
    ...COMPAT_CHECKS.map((c) => {
      const r = report.results.find((x) => x.id === c.id)!;
      return `[${tag[r.state]}] ${c.label}${c.required ? '' : ' (optional)'}: ${r.detail}`;
    }),
    '',
    ...Object.entries(report.system).map(([k, v]) => `${k}: ${v}`),
  ];
  if(report.gpu){
    if(report.gpu.device) lines.push(`GPU device: ${report.gpu.device}`);
    if(report.gpu.renderer) lines.push(`WebGL renderer: ${report.gpu.renderer}`);
    const c = report.gpu.classification;
    if(c) lines.push(`GPU type: ${c.kind} (${c.confidence}, from ${c.source})`);
    const limits = Object.entries(report.gpu.limits).map(([k, v]) => `${k}=${v}`).join(', ');
    if(limits) lines.push(`GPU limits: ${limits}`);
    if(report.gpu.features.length) lines.push(`GPU features: ${report.gpu.features.join(', ')}`);
  }
  return lines.join('\n');
}
