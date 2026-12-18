/**
 * Which kind of GPU the game is drawing on. Browsers don't say whether a GPU
 * is integrated, and Chromium leaves WebGPU's model fields empty, so the model
 * comes from WebGL's renderer string and WebGPU's vendor is the cross-check.
 */

export type GpuKind = 'discrete' | 'integrated' | 'unified' | 'software' | 'unknown';
export type GpuConfidence = 'certain' | 'likely';

export interface GpuClassification {
  kind: GpuKind;
  confidence: GpuConfidence;
  /** What decided it: the model name, the WebGPU architecture, or nothing usable. */
  source: 'model' | 'architecture' | 'mismatch' | 'none';
}

export interface RendererProbe {
  vendor?: string;
  renderer?: string;
}

const DIRECT3D_TAIL = /\s+(Direct3D|D3D|OpenGL|Vulkan|Metal|vs_|ps_).*$/i;

/**
 * Turn a WebGL renderer string into a model name. Handles ANGLE on Windows,
 * Linux and macOS ("ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 Ti (0x00002D04)
 * Direct3D11 vs_5_0 ps_5_0, D3D11)"), Mesa prefixes, and Firefox's
 * ", or similar" suffix.
 */
export function rendererModel(renderer?: string): string | undefined {
  if(!renderer) return undefined;
  let s = renderer.trim().replace(/,\s*or similar\s*$/i, '');
  const angle = s.match(/^ANGLE \((.*)\)$/s);
  if(angle){
    const parts = angle[1].split(/,\s*/);
    s = parts.length > 1 ? parts[1] : parts[0];
  }
  s = s
    .replace(/^ANGLE Metal Renderer:\s*/i, '')
    .replace(/^Mesa\s+/i, '')
    .replace(/\s*\(0x[0-9a-f]+\)/ig, '')
    .replace(/\s*\([A-Z0-9]{2,4} GT\d\)/g, '')
    .replace(DIRECT3D_TAIL, '')
    .replace(/\s+/g, ' ')
    .trim();
  return s || undefined;
}

/** The GPU maker a model or vendor string points at, for the WebGPU cross-check. */
export function gpuFamily(text?: string): string | undefined {
  if(!text) return undefined;
  const t = text.toLowerCase();
  if(/nvidia|geforce|quadro|rtx|tesla/.test(t)) return 'nvidia';
  if(/\bamd\b|radeon|\bati\b|firepro/.test(t)) return 'amd';
  if(/intel/.test(t)) return 'intel';
  if(/apple/.test(t)) return 'apple';
  if(/qualcomm|adreno/.test(t)) return 'qualcomm';
  if(/\barm\b|mali/.test(t)) return 'arm';
  return undefined;
}

const SOFTWARE = /swiftshader|llvmpipe|softpipe|basic render|microsoft basic/i;
const DISCRETE = [
  /geforce|quadro|tesla|\brtx\b|nvidia [atl]\d/i,
  /radeon.*\brx\s?\d|\brx\s?\d{3,4}|radeon pro w\d|radeon pro \d{3,4}|radeon vii|firepro/i,
  /\barc(\(tm\))?\s+(pro\s+)?[ab]\d{2,3}/i,
];
const INTEGRATED = [
  /\buhd\b|iris|hd graphics|intel(\(r\))? graphics|\barc(\(tm\))? graphics/i,
  /radeon(\(tm\))? graphics|radeon(\(tm\))?\s+\d{3,4}[ms]\b|\bvega \d|radeon r\d graphics/i,
  /adreno|mali|powervr/i,
];
const UNIFIED = /\bapple\b/i;

/** Intel and NVIDIA architectures that settle the kind when there is no model name. */
function classifyArchitecture(vendor?: string, architecture?: string): GpuKind {
  const v = (vendor ?? '').toLowerCase();
  const a = (architecture ?? '').toLowerCase();
  if(v === 'nvidia') return 'discrete';
  if(v === 'apple') return 'unified';
  if(v === 'intel'){
    if(/hpg|alchemist|battlemage/.test(a)) return 'discrete';
    if(/^gen-|xe-lp|xe2-lp|lpg/.test(a)) return 'integrated';
  }
  return 'unknown';
}

export function classifyGpu(
  webgpu: { vendor?: string; architecture?: string; fallback?: boolean } | undefined,
  probe: RendererProbe | undefined,
): GpuClassification {
  if(webgpu?.fallback) return { kind: 'software', confidence: 'certain', source: 'architecture' };
  const model = rendererModel(probe?.renderer);

  if(model){
    // WebGL and WebGPU normally share the GPU; if they name different makers, guess nothing.
    const modelFamily = gpuFamily(model) ?? gpuFamily(probe?.vendor);
    const webgpuFamily = gpuFamily(webgpu?.vendor);
    if(modelFamily && webgpuFamily && modelFamily !== webgpuFamily){
      return { kind: 'unknown', confidence: 'likely', source: 'mismatch' };
    }
    if(SOFTWARE.test(model)) return { kind: 'software', confidence: 'certain', source: 'model' };
    if(DISCRETE.some((re) => re.test(model))) return { kind: 'discrete', confidence: 'certain', source: 'model' };
    if(INTEGRATED.some((re) => re.test(model))) return { kind: 'integrated', confidence: 'certain', source: 'model' };
    if(UNIFIED.test(model)) return { kind: 'unified', confidence: 'certain', source: 'model' };
  }

  const byArch = classifyArchitecture(webgpu?.vendor, webgpu?.architecture);
  if(byArch !== 'unknown') return { kind: byArch, confidence: 'likely', source: 'architecture' };
  return { kind: 'unknown', confidence: 'likely', source: 'none' };
}

/** Read WebGL's unmasked renderer from a throwaway context. Never throws. */
export function probeRenderer(win: any): RendererProbe | undefined {
  try{
    const canvas = win.document?.createElement?.('canvas');
    const gl = canvas?.getContext?.('webgl2') ?? canvas?.getContext?.('webgl');
    if(!gl) return undefined;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const probe: RendererProbe = ext
      ? { vendor: gl.getParameter(ext.UNMASKED_VENDOR_WEBGL), renderer: gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) }
      : { vendor: gl.getParameter(gl.VENDOR), renderer: gl.getParameter(gl.RENDERER) };
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return probe;
  }catch{
    return undefined;
  }
}
