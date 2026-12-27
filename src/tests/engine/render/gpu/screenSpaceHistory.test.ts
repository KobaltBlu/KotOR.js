/** @jest-environment node */
import { describe, expect, it } from '@jest/globals';

(globalThis as any).GPUBufferUsage ??= { MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8, INDEX: 16, VERTEX: 32, UNIFORM: 64, STORAGE: 128, INDIRECT: 256, QUERY_RESOLVE: 512 };

import { GPUCamera } from '@gpu';
import { GpuScreenSpace } from '@engine/render/gpu/GpuScreenSpace';

const texture = (d: any): any => {
  const views = new Map<string, any>();
  return {
    label: d.label, format: d.format, width: d.size[0], height: d.size[1], mipLevelCount: d.mipLevelCount ?? 1, destroy() {},
    createView: (v: any = {}) => { const key = JSON.stringify(v); if (!views.has(key)) views.set(key, { of: d.label, key }); return views.get(key); },
  };
};

/** Runs frames and notes, per pass, what was drawn into and what was bound at each binding. */
function run() {
  const passes: { label: string; into: any[]; bound: Map<number, any> }[] = [];
  const device: any = {
    createShaderModule: () => ({}), createBuffer: () => ({ destroy() {} }), createSampler: () => ({}), createTexture: texture,
    createRenderPipeline: () => ({ getBindGroupLayout: () => ({}) }), createBindGroup: (d: any) => d, queue: { writeBuffer() {}, writeTexture() {} },
  };
  const pass = (d: any) => ({
    setPipeline() {}, draw() {}, end() {},
    setBindGroup: (_i: number, g: any) => passes.push({ label: d.label, into: d.colorAttachments.map((a: any) => a.view), bound: new Map(g.entries.map((e: any) => [e.binding, e.resource])) }),
  });
  const encoder: any = { beginRenderPass: pass };
  const effect = new GpuScreenSpace(device);
  effect.apply({ ambientOcclusion: true, contactShadows: true, reflections: true, temporalNoise: true });
  const wrap = (label: string) => { const t = texture({ label, size: [64, 32], format: 'x' }); return { ...t, handle: t }; };
  const inputs: any = { color: wrap('color'), depth: wrap('depth'), normals: wrap('normals'), camera: new GPUCamera(55, 2, 0.1, 100, true), width: 64, height: 32, generation: 1, glow: null, glowBounds: null };
  const frame = () => {
    passes.length = 0;
    effect.encode(encoder, inputs);
    effect.composite(pass({ label: 'composite', colorAttachments: [] }) as any, { colorFormat: 'x', normalsFormat: 'x', depthFormat: 'x', sampleCount: 1 } as any);
    const of = (label: string) => passes.find((p) => p.label === label)!;
    return { occlusion: of('screen-space-occlusion-resolve'), reflection: of('screen-space-reflection-resolve'), composite: of('composite') };
  };
  return { effect, frame };
}

describe('screen-space history', () => {
  it('reads what the frame before wrote, and shows what this one did', () => {
    const { frame } = run();
    let last = frame();
    for (let i = 0; i < 5; i++) {
      const now = frame();
      expect(now.occlusion.bound.get(7)).toBe(last.occlusion.into[0]);
      expect(now.reflection.bound.get(10)).toBe(last.reflection.into[0]);
      expect(now.reflection.bound.get(11)).toBe(last.reflection.into[1]);
      expect(now.occlusion.into[0]).not.toBe(last.occlusion.into[0]);
      expect([now.composite.bound.get(4), now.composite.bound.get(5), now.composite.bound.get(12)]).toEqual([now.occlusion.into[0], ...now.reflection.into]);
      last = now;
    }
  });

  it('keeps a second camera to its own frames', () => {
    const { effect, frame } = run();
    const first = frame();
    effect.views.swap();
    const other = frame(), otherNext = frame();
    expect(otherNext.occlusion.bound.get(7)).toBe(other.occlusion.into[0]);
    effect.views.swap();
    const back = frame();
    expect(back.occlusion.bound.get(7)).toBe(first.occlusion.into[0]);
    expect(back.composite.bound.get(4)).toBe(back.occlusion.into[0]);
  });
});
