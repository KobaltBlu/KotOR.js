/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { classifyGpu, gpuFamily, probeRenderer, rendererModel } from '@apps/common/compat/gpuClassify';
import { checkGpuKind, describeGpu, GpuInfo } from '@apps/common/compat/browserCompatibility';
import { gpuGuideFor } from '@apps/common/compat/gpuGuides';

describe('rendererModel', () => {
  it.each([
    ['ANGLE (NVIDIA, NVIDIA GeForce RTX 5060 Ti (0x00002D04) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'NVIDIA GeForce RTX 5060 Ti'],
    ['ANGLE (Intel, Intel(R) UHD Graphics 770 (0x00004680) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel(R) UHD Graphics 770'],
    ['ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6)', 'Intel(R) UHD Graphics 620'],
    ['ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)', 'Apple M2'],
    ['ANGLE (NVIDIA, NVIDIA GeForce GTX 980 Direct3D11 vs_5_0 ps_5_0), or similar', 'NVIDIA GeForce GTX 980'],
    ['Intel(R) HD Graphics 400, or similar', 'Intel(R) HD Graphics 400'],
    ['Apple GPU', 'Apple GPU'],
  ])('%s', (renderer, model) => {
    expect(rendererModel(renderer)).toBe(model);
  });

  it('returns undefined for nothing', () => {
    expect(rendererModel(undefined)).toBeUndefined();
    expect(rendererModel('  ')).toBeUndefined();
  });
});

describe('classifyGpu', () => {
  const angle = (vendor: string, model: string) => ({ renderer: `ANGLE (${vendor}, ${model} (0x00001234) Direct3D11 vs_5_0 ps_5_0, D3D11)` });

  it.each([
    ['nvidia', 'NVIDIA', 'NVIDIA GeForce RTX 5060 Ti', 'discrete'],
    ['nvidia', 'NVIDIA', 'NVIDIA RTX A2000 Laptop GPU', 'discrete'],
    ['intel', 'Intel', 'Intel(R) UHD Graphics 770', 'integrated'],
    ['intel', 'Intel', 'Intel(R) Iris(R) Xe Graphics', 'integrated'],
    ['intel', 'Intel', 'Intel(R) Arc(TM) Graphics', 'integrated'],
    ['intel', 'Intel', 'Intel(R) Arc(TM) A770 Graphics', 'discrete'],
    ['intel', 'Intel', 'Intel(R) Arc(TM) B580 Graphics', 'discrete'],
    ['amd', 'AMD', 'AMD Radeon(TM) 780M', 'integrated'],
    ['amd', 'AMD', 'AMD Radeon(TM) Graphics', 'integrated'],
    ['amd', 'AMD', 'AMD Radeon 8060S Graphics', 'integrated'],
    ['amd', 'AMD', 'AMD Radeon RX 7800 XT', 'discrete'],
    ['amd', 'AMD', 'AMD Radeon RX 7600M XT', 'discrete'],
    ['apple', 'Apple', 'Apple M3 Pro', 'unified'],
    ['qualcomm', 'Qualcomm', 'Qualcomm(R) Adreno(TM) X1-85 GPU', 'integrated'],
  ])('%s %s', (webgpuVendor, angleVendor, model, kind) => {
    const c = classifyGpu({ vendor: webgpuVendor }, angle(angleVendor, model));
    expect(c).toEqual({ kind, confidence: 'certain', source: 'model' });
  });

  it('marks software renderers', () => {
    expect(classifyGpu({ vendor: 'google', fallback: true }, undefined).kind).toBe('software');
    expect(classifyGpu({ vendor: 'google' }, { renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)' }).kind).toBe('software');
  });

  it('falls back to the WebGPU architecture when there is no model', () => {
    expect(classifyGpu({ vendor: 'intel', architecture: 'gen-12lp' }, undefined)).toEqual({ kind: 'integrated', confidence: 'likely', source: 'architecture' });
    expect(classifyGpu({ vendor: 'intel', architecture: 'xe-hpg' }, undefined)).toEqual({ kind: 'discrete', confidence: 'likely', source: 'architecture' });
    expect(classifyGpu({ vendor: 'nvidia', architecture: 'blackwell' }, undefined)).toEqual({ kind: 'discrete', confidence: 'likely', source: 'architecture' });
    expect(classifyGpu({ vendor: 'amd', architecture: 'rdna-3' }, undefined).kind).toBe('unknown');
  });

  it('guesses nothing when WebGL and WebGPU name different makers', () => {
    const c = classifyGpu({ vendor: 'nvidia', architecture: 'blackwell' }, angle('Intel', 'Intel(R) UHD Graphics 770'));
    expect(c).toEqual({ kind: 'unknown', confidence: 'likely', source: 'mismatch' });
  });

  it('knows GPU makers', () => {
    expect(gpuFamily('Google Inc. (NVIDIA)')).toBe('nvidia');
    expect(gpuFamily('AMD Radeon(TM) Graphics')).toBe('amd');
  });
});

describe('probeRenderer', () => {
  it('is undefined without WebGL or when it throws', () => {
    expect(probeRenderer({})).toBeUndefined();
    expect(probeRenderer({ document: { createElement: () => ({ getContext: (): null => null }) } })).toBeUndefined();
    expect(probeRenderer({ document: { createElement: () => { throw new Error('no'); } } })).toBeUndefined();
  });

  it('reads the unmasked renderer and releases the context', () => {
    let lost = false;
    const gl = {
      getExtension: (n: string) => n === 'WEBGL_debug_renderer_info' ? { UNMASKED_VENDOR_WEBGL: 1, UNMASKED_RENDERER_WEBGL: 2 } : { loseContext: () => { lost = true; } },
      getParameter: (p: number) => p === 1 ? 'Google Inc. (Intel)' : 'ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11)',
    };
    const probe = probeRenderer({ document: { createElement: () => ({ getContext: () => gl }) } });
    expect(probe?.renderer).toContain('UHD Graphics 770');
    expect(lost).toBe(true);
  });
});

describe('checkGpuKind and describeGpu', () => {
  const gpu = (kind: any, confidence: any = 'certain', model = 'Intel(R) UHD Graphics 770'): GpuInfo => ({
    vendor: 'Intel', fallback: false, features: [], limits: {}, model, classification: { kind, confidence, source: 'model' },
  });

  it('warns only for integrated graphics', () => {
    expect(checkGpuKind(gpu('integrated')).state).toBe('warn');
    expect(checkGpuKind(gpu('discrete', 'certain', 'NVIDIA GeForce RTX 5060 Ti')).state).toBe('pass');
    expect(checkGpuKind(gpu('unified', 'certain', 'Apple M2')).state).toBe('pass');
    expect(checkGpuKind(gpu('unknown')).state).toBe('pass');
    expect(checkGpuKind(undefined).state).toBe('pass');
  });

  it('says "probably" when it only had the architecture', () => {
    expect(checkGpuKind(gpu('integrated', 'likely')).detail).toContain('probably the integrated graphics');
    expect(describeGpu(gpu('integrated', 'likely'))).toBe('Intel(R) UHD Graphics 770 (probably integrated graphics)');
    expect(describeGpu(gpu('discrete', 'certain', 'NVIDIA GeForce RTX 5060 Ti'))).toBe('NVIDIA GeForce RTX 5060 Ti (dedicated graphics card)');
  });
});

describe('gpuGuideFor', () => {
  it('picks the guide for the browser, OS and desktop app', () => {
    const chrome = gpuGuideFor({ browser: 'Chrome', os: 'Windows' });
    expect(chrome.title).toBe('Chrome on Windows');
    expect(chrome.steps.map((s) => s.copy)).toContain('chrome://flags/#force-high-performance-gpu');
    expect(chrome.verify?.copy).toBe('chrome://gpu');
    expect(gpuGuideFor({ browser: 'Edge', os: 'Windows' }).steps.map((s) => s.copy)).toContain('edge://flags/#force-high-performance-gpu');
    expect(gpuGuideFor({ browser: 'Firefox', os: 'Windows' }).verify?.copy).toBe('about:support');
    expect(gpuGuideFor({ browser: 'Chrome', os: 'Linux' }).title).toBe('Linux');
    expect(gpuGuideFor({ browser: 'Safari', os: 'macOS' }).title).toBe('Mac with two GPUs');
    const desktop = gpuGuideFor({ browser: 'Electron', os: 'Windows', desktopShell: 'electron' });
    expect(desktop.title).toBe('KotOR.js desktop app on Windows');
    expect(desktop.steps.some((s) => /chrome:\/\//.test(s.copy ?? ''))).toBe(false);
  });
});
