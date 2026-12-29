import { describe, expect, it } from '@jest/globals';
import { Matrix4, Vector3 } from '@math';
import { GPUCamera } from '@gpu';
import { computeFlareElements, type FlareLight } from '@engine/render/gpu/GpuLensFlares';

function camera(): GPUCamera {
  const cam = new GPUCamera(60, 1, 0.1, 100);
  // At the origin looking down -Z.
  cam.setWorldMatrix(new Matrix4());
  return cam;
}

function light(position: Vector3, fade = 1): FlareLight {
  return {
    flare: {
      radius: 20,
      sizes: [1, 2],
      positions: [1, -0.5],
      colorShifts: [{ r: 0, g: 0, b: 0 }, { r: 0.5, g: 0, b: 0 }],
      textures: ['flare_a', 'flare_b'],
    },
    color: { r: 0.5, g: 0.5, b: 0.5 },
    flareOcclusionFade: fade,
    getWorldPosition: (out: Vector3) => out.copy(position),
  };
}

describe('computeFlareElements', () => {
  it('puts element 1.0 on the light and -0.5 through the screen centre', () => {
    const elements = computeFlareElements([light(new Vector3(2, 1, -5))], camera(), { delta: 0, occluded: null });
    expect(elements).toHaveLength(2);
    const [onLight, opposite] = elements;
    expect(onLight.texture).toBe('flare_a');
    expect(onLight.x).toBeGreaterThan(0);
    expect(onLight.y).toBeGreaterThan(0);
    expect(opposite.x).toBeCloseTo(-0.5 * onLight.x);
    expect(opposite.y).toBeCloseTo(-0.5 * onLight.y);
    // Twice the size, and the red shift shows.
    expect(opposite.halfWidth).toBeCloseTo(onLight.halfWidth * 2);
    expect(opposite.r).toBeGreaterThan(opposite.g);
  });

  it('skips lights behind the camera or beyond the flare radius', () => {
    expect(computeFlareElements([light(new Vector3(0, 0, 5))], camera(), { delta: 0, occluded: null })).toHaveLength(0);
    expect(computeFlareElements([light(new Vector3(0, 0, -30))], camera(), { delta: 0, occluded: null })).toHaveLength(0);
  });

  it('keeps fading a light behind the camera', () => {
    const behind = light(new Vector3(0, 0, 5), 1);
    expect(computeFlareElements([behind], camera(), { delta: 0.1, occluded: () => true })).toHaveLength(0);
    expect(behind.flareOcclusionFade).toBeLessThan(1);
  });

  it('fades out an occluded flare and stops drawing it at zero', () => {
    const blocked = light(new Vector3(0, 0, -5), 0.1);
    const elements = computeFlareElements([blocked], camera(), { delta: 1, occluded: () => true });
    expect(blocked.flareOcclusionFade).toBe(0);
    expect(elements).toHaveLength(0);
    const clear = light(new Vector3(0, 0, -5), 0);
    computeFlareElements([clear], camera(), { delta: 0.1, occluded: () => false });
    expect(clear.flareOcclusionFade).toBeCloseTo(0.3);
  });
});
