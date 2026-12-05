import { describe, expect, it } from '@jest/globals';
import { Vector3 } from '@math';
import { bakeResolution, chartPad, chartUVs, dilate, rasterizeIrradiance, toHalf, BAKE_MAX_RESOLUTION, BAKE_MIN_RESOLUTION } from '@engine/render/gpu/GpuPlaceableLightmaps';

const noSun = { ambient: { r: 0.1, g: 0.2, b: 0.3 }, sunColor: { r: 0, g: 0, b: 0 }, sunDirection: { x: 0, y: 0, z: 1 } };

/** One upward-facing triangle on z = 0 with its chart. */
function floorTriangle(resolution: number) {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  return { positions, normals, uv: chartUVs(1, resolution) };
}

describe('placeable lightmap bake', () => {
  it('sizes lightmaps by extent and triangle count within bounds', () => {
    expect(bakeResolution(0, 1)).toBe(BAKE_MIN_RESOLUTION);
    expect(bakeResolution(2, 1)).toBe(48);
    expect(bakeResolution(100, 1)).toBe(BAKE_MAX_RESOLUTION);
    expect(bakeResolution(0.25, 36)).toBe(48); // 6×6 charts of 8 texels
  });

  it('lays one padded chart per triangle without inverting', () => {
    const uv = chartUVs(5, 32);
    const grid = 3, cell = 1 / grid, pad = chartPad(cell, 32);
    expect(pad).toBeGreaterThan(0);
    expect(pad).toBeLessThan(cell / 2);
    // Triangle 4 sits in cell (1, 1).
    expect(Array.from(uv.subarray(24, 30))).toEqual([cell + pad, cell + pad, 2 * cell - pad, cell + pad, cell + pad, 2 * cell - pad].map(Math.fround));
  });

  it('bakes ambient everywhere and adds sun by N·L', () => {
    const { positions, normals, uv } = floorTriangle(16);
    const ambientOnly = rasterizeIrradiance(positions, normals, uv, 16, noSun, []);
    expect(ambientOnly[0]).toBeCloseTo(0.1);
    expect(ambientOnly[2]).toBeCloseTo(0.3);
    const lit = rasterizeIrradiance(positions, normals, uv, 16, { ...noSun, sunColor: { r: 1, g: 1, b: 1 }, sunDirection: { x: 0, y: 0, z: 1 } }, []);
    // A covered texel: ambient + full sun, saturated at 1 (red 0.1 + 1).
    const texel = (4 * 16 + 4) * 4;
    expect(lit[texel]).toBe(1);
    // Sun from below does nothing.
    const under = rasterizeIrradiance(positions, normals, uv, 16, { ...noSun, sunColor: { r: 1, g: 1, b: 1 }, sunDirection: { x: 0, y: 0, z: -1 } }, []);
    expect(under[texel]).toBeCloseTo(0.1);
  });

  it('adds static lights with attenuation, ambient lights without N·L', () => {
    const { positions, normals, uv } = floorTriangle(16);
    const texel = (4 * 16 + 4) * 4;
    const above = { position: new Vector3(0.3, 0.3, 1), radius: 10, color: { r: 1, g: 0, b: 0 }, ambient: false };
    const below = { ...above, position: new Vector3(0.3, 0.3, -1) };
    const lit = rasterizeIrradiance(positions, normals, uv, 16, noSun, [above]);
    expect(lit[texel]).toBeGreaterThan(0.5);
    expect(lit[texel + 1]).toBeCloseTo(0.2);
    expect(rasterizeIrradiance(positions, normals, uv, 16, noSun, [below])[texel]).toBeCloseTo(0.1);
    expect(rasterizeIrradiance(positions, normals, uv, 16, noSun, [{ ...below, ambient: true }])[texel]).toBeGreaterThan(0.5);
  });

  it('saturates each channel at 1, as the original vertex-colour bake does', () => {
    const { positions, normals, uv } = floorTriangle(16);
    const texel = (4 * 16 + 4) * 4;
    const bright = { ambient: { r: 0.6, g: 0.2, b: 1.4 }, sunColor: { r: 0.6, g: 0.3, b: 0 }, sunDirection: { x: 0, y: 0, z: 1 } };
    const lit = rasterizeIrradiance(positions, normals, uv, 16, bright, []);
    expect(lit[texel]).toBe(1);
    expect(lit[texel + 1]).toBeCloseTo(0.5);
    expect(lit[texel + 2]).toBe(1);
    // Uncovered texels keep the saturated ambient.
    expect(lit[2]).toBe(1);
    // Negative light (a darkening light) stops at black.
    const dark = rasterizeIrradiance(positions, normals, uv, 16, noSun, [{ position: new Vector3(0.3, 0.3, 1), radius: 10, color: { r: -5, g: 0, b: 0 }, ambient: true }]);
    expect(dark[texel]).toBe(0);
  });

  it('dilates covered texels into empty neighbours', () => {
    const data = new Float32Array(3 * 1 * 4);
    data.set([1, 2, 3, 1], 4);
    const filled = new Uint8Array([0, 1, 0]);
    dilate(data, filled, 3, 1, 1);
    expect(Array.from(data.subarray(0, 3))).toEqual([1, 2, 3]);
    expect(Array.from(filled)).toEqual([1, 1, 1]);
  });

  it('encodes half floats', () => {
    expect(toHalf(0)).toBe(0);
    expect(toHalf(1)).toBe(0x3c00);
    expect(toHalf(-2)).toBe(0xc000);
    expect(toHalf(0.5)).toBe(0x3800);
    expect(toHalf(1e6)).toBe(0x7bff);
  });
});
