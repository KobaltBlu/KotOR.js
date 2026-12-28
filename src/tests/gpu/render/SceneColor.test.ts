/** @jest-environment node */
import { describe, expect, it } from '@jest/globals';

(globalThis as any).GPUTextureUsage ??= { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 };

import { RenderTargets } from '@gpu/render/RenderTargets';
import { SceneColor } from '@gpu/render/SceneColor';

function make() {
  const made: string[] = [];
  const device: any = { createTexture: (d: any) => { made.push(d.label); return { width: d.size[0], height: d.size[1], format: d.format, createView: () => ({}), destroy() {} }; } };
  const targets = new RenderTargets(device);
  targets.resize(64, 32);
  return { made, targets, scene: new SceneColor(targets, 'rgba16float') };
}

describe('SceneColor', () => {
  it('takes turns between two textures, starting every frame in the same one', () => {
    const { scene, made } = make();
    const first = scene.start();
    expect(made).toHaveLength(1); // the second only once an effect needs it
    expect(scene.replace()).toBe(first);
    const second = scene.texture;
    expect(second).not.toBe(first);
    expect(scene.replace()).toBe(second);
    expect(scene.texture).toBe(first);
    scene.replace(); // an odd number of redraws leaves the scene in the other one
    expect(scene.texture).toBe(second);
    expect(scene.start()).toBe(first);
    expect(made).toHaveLength(2);
  });

  it('makes both anew at another size', () => {
    const { scene, targets } = make();
    const first = scene.start();
    scene.replace();
    const second = scene.texture;
    targets.resize(128, 64);
    const resized = scene.start();
    expect(resized).not.toBe(first);
    expect(scene.replace()).toBe(resized);
    expect(scene.texture).not.toBe(second);
    expect(scene.texture.width).toBe(128);
  });
});
