import { describe, expect, it } from '@jest/globals';
import { DEPTH_OF_FIELD_RADIUS, writeDepthOfFieldParams } from '@engine/render/gpu/GpuDepthOfField';
import { PerspectiveCamera } from '@gpu';
import { drawsSolidDepth } from '@gpu/render/Renderer';
import { createShaderComposer } from '@gpu/shaders';
import odysseyStaticSource from '@engine/render/gpu/shaders/odysseyStatic.wgsl';

describe('depth of field', () => {
  it('turns the depth the camera draws back into metres', () => {
    const camera = new PerspectiveCamera(55, 16 / 9, 0.05, 15000);
    const e = camera.projectionMatrix.elements;
    const out = new Float32Array(8);
    writeDepthOfFieldParams(out, { distance: 4, range: 1.5, amount: 0.5 }, e, 1080);
    for (const metres of [0.2, 4, 60, 2000]) {
      const depth = (e[10] * -metres + e[14]) / metres;
      // As blur_at in odysseyDepthOfField.wgsl.
      expect(Math.abs(out[1]) / Math.abs(depth + out[0]) / metres).toBeCloseTo(1, 2);
    }
    expect([out[2], out[3]]).toEqual([4, 0.75]);
  });

  it('blurs by the picture\u2019s height, so it looks the same at any size', () => {
    const radius = (height: number, amount = 1) => { const out = new Float32Array(8); writeDepthOfFieldParams(out, { distance: 4, range: 1, amount }, new Float32Array(16), height); return out[4]; };
    expect(radius(1080)).toBeCloseTo(DEPTH_OF_FIELD_RADIUS * 1080);
    expect(radius(2160)).toBeCloseTo(DEPTH_OF_FIELD_RADIUS * 2160);
    expect(radius(1080, 3)).toBeCloseTo(DEPTH_OF_FIELD_RADIUS * 1080);
  });

  describe('solid depth', () => {
    const shaders = new Set(['odysseyStatic']);
    const cloth = {
      shader: 'odysseyStatic', transparent: true, blending: 'normal' as const, depthWrite: true, depthTest: true,
      colorWrite: true, distortionMask: false, backdrop: false,
    };
    const drawn = (material: Partial<typeof cloth> | { blending: 'additive' }, overlay = false) => drawsSolidDepth({ overlay, material: { ...cloth, ...material } }, shaders);

    it('takes in clothes drawn with a blended texture', () => {
      expect(drawn({})).toBe(true);
    });

    it('leaves out what the opaque depth has, what hides nothing and what is not in the scene', () => {
      expect(drawn({ transparent: false })).toBe(false);
      expect(drawn({ blending: 'additive' })).toBe(false);
      expect(drawn({ depthWrite: false })).toBe(false);
      expect(drawn({ backdrop: true })).toBe(false);
      expect(drawn({ distortionMask: true })).toBe(false);
      expect(drawn({ shader: 'odysseyParticle' })).toBe(false);
      expect(drawn({}, true)).toBe(false);
    });

    it('keeps only texels that hide more than they let through, so glass stays out', () => {
      const code = createShaderComposer().compose(odysseyStaticSource, { SOLID_DEPTH: true, WRITE_NORMALS: true });
      expect(code).toContain('if (shade_fragment(input).a < 0.5) { discard; }');
      expect(code.match(/@fragment/g)?.length).toBe(1);
    });
  });
});
