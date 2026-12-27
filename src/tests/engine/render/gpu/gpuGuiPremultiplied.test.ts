/**
 * A menu's 3D view lies over the panel's art: its frame is premultiplied, so
 * it is blended that way, and other art as before.
 * @jest-environment node
 */
import { expect, it } from "@jest/globals";

(globalThis as any).GPUTextureUsage ??= { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 };

import { GUI_VERTEX_FLOATS } from "@engine/render/gpu/GpuGUIDrawList";
import { GpuGUIRenderer } from "@engine/render/gpu/GpuGUIRenderer";

it("blends 3D views premultiplied", () => {
  const made: any[] = [];
  const nothing = new Proxy({}, { get: () => () => ({}) });
  const device = new Proxy({
    createRenderPipeline: (d: any) => { made.push(d.fragment); return d; },
    createBuffer: (d: any) => ({ size: d.size, destroy() {} }),
    createTexture: () => ({ createView: () => ({}) }),
    createCommandEncoder: () => ({ beginComputePass: () => nothing, finish: () => ({}) }),
    createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
    queue: { writeTexture() {}, writeBuffer() {}, submit() {} },
  } as any, { get: (target, key) => target[key] ?? (() => ({})) }) as GPUDevice;
  const renderer = new GpuGUIRenderer(device);
  renderer.textureFor = () => ({ createView: () => ({}) }) as any;
  renderer.premultipliedFor = (name) => name === "view";
  const list = renderer.list as any;
  list.vertexCount = 12;
  list.vertices = new Float32Array(12 * GUI_VERTEX_FLOATS);
  list.batches.push({ border: "panel", highlight: null, first: 0, count: 6, clip: null }, { border: "view", highlight: null, first: 6, count: 6, clip: null });
  renderer.encode({ beginRenderPass: () => nothing } as any, { color: { width: 8, height: 8, createView: () => ({}) }, format: "rgba8unorm" } as any);
  expect(made.map((f) => [f.targets[0].blend.color.srcFactor, f.constants.PREMULTIPLIED])).toEqual([["src-alpha", 0], ["one", 1]]);
});
