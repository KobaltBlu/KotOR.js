import { describe, expect, it } from '@jest/globals';
import { ABERRATION_LOOK, ABERRATION_REACH, GpuChromaticAberration, writeAberrationParams } from '@engine/render/gpu/GpuChromaticAberration';

describe('chromatic aberration', () => {
  it('parts the colours by the amount asked for, on each side of a split', () => {
    const out = new Float32Array(4);
    writeAberrationParams(out, 1, 0.5, 0.4);
    expect(out[0]).toBeCloseTo(ABERRATION_REACH);
    expect(out[1]).toBeCloseTo(ABERRATION_REACH / 2);
    expect(out[2]).toBeCloseTo(0.4);
    writeAberrationParams(out, -1, 0, null);
    expect([...out]).toEqual([0, 0, 0, 0]);
  });

  it('runs only while there is some on either side of a split', () => {
    const make = () => ({});
    const device = { createBindGroupLayout: make, createPipelineLayout: make, createShaderModule: make, createSampler: make, createBuffer: make } as unknown as GPUDevice;
    const lens = new GpuChromaticAberration(device);
    expect(lens.enabled).toBe(false);
    lens.set(ABERRATION_LOOK);
    expect(lens.enabled).toBe(true);
    lens.set(0, ABERRATION_LOOK, 0.5);
    expect(lens.enabled).toBe(true);
    // Without a split there is no other side.
    lens.set(0, ABERRATION_LOOK);
    expect(lens.enabled).toBe(false);
  });
});
