/**
 * @jest-environment node
 *
 * A control's highlight map still loading over a ready border must add
 * nothing (transparent), not the renderer's white stand-in, so the hover
 * highlight doesn't flash white before its texture pops in.
 */
import { describe, expect, it } from "@jest/globals";

(globalThis as any).GPUTextureUsage ??= { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 };

import { GUI_VERTEX_FLOATS } from "@engine/render/gpu/GpuGuiDrawList";
import { GpuGuiRenderer } from "@engine/render/gpu/GpuGuiRenderer";

interface FakeTexture { label: string; pixel?: Uint8Array; createView(): { texture: FakeTexture } }

function fakeDevice() {
  const groups: { entries: { binding: number; resource: any }[] }[] = [];
  const texture = (label: string): FakeTexture => {
    const t: FakeTexture = { label, createView: () => ({ texture: t }) };
    return t;
  };
  const pass = { setVertexBuffer() {}, setScissorRect() {}, setPipeline() {}, setBindGroup() {}, draw() {}, end() {} };
  // The edge noise bake (a compute pass at construction); its bind group is not the GUI's.
  const bakeLayout = {};
  const computePass = { setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {} };
  const device = {
    createComputePipeline: () => ({ getBindGroupLayout: () => bakeLayout }),
    createCommandEncoder: () => ({ beginComputePass: () => computePass, finish: () => ({}) }),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createShaderModule: () => ({}),
    createSampler: (d: GPUSamplerDescriptor = {}) => ({ ...d }),
    createTexture: (d: { label: string }) => texture(d.label),
    createBuffer: (d: { size: number }) => ({ size: d.size, destroy() {} }),
    createRenderPipeline: () => ({}),
    createBindGroup: (d: { layout: unknown; entries: { binding: number; resource: any }[] }) => { if (d.layout !== bakeLayout) groups.push(d); return d; },
    queue: {
      writeTexture: (dst: { texture: FakeTexture }, data: Uint8Array) => { dst.texture.pixel = data; },
      writeBuffer() {},
      submit() {},
    },
  };
  const encoder = { beginRenderPass: () => pass } as unknown as GPUCommandEncoder;
  return { device: device as unknown as GPUDevice, groups, encoder };
}

function drawOne(renderer: GpuGuiRenderer, encoder: GPUCommandEncoder, border: string | null, highlight: string | null): void {
  const list = renderer.list as any;
  list.vertexCount = 6;
  list.vertices = new Float32Array(6 * GUI_VERTEX_FLOATS);
  list.batches.length = 0;
  list.batches.push({ border, highlight, first: 0, count: 6, clip: null });
  const color = { width: 64, height: 64, createView: () => ({}) };
  renderer.encode(encoder, { color, format: "rgba8unorm" } as any);
}

describe("GUI highlight map still loading", () => {
  it("binds a transparent highlight over a ready border, then the real map once loaded", () => {
    const { device, groups, encoder } = fakeDevice();
    const renderer = new GpuGuiRenderer(device);
    const borderTexture = { createView: () => ({ name: "border" }) };
    const highlightTexture = { createView: () => ({ name: "hilight" }) };
    const loaded = new Map<string, unknown>([["border", borderTexture]]);
    renderer.textureFor = (name) => (loaded.get(name) as any) ?? null;

    drawOne(renderer, encoder, "border", "hilight");
    const pending = groups.at(-1)!.entries.find((e) => e.binding === 1)!.resource;
    expect(Array.from(pending.texture.pixel)).toEqual([0, 0, 0, 0]);

    loaded.set("hilight", highlightTexture);
    drawOne(renderer, encoder, "border", "hilight");
    expect(groups.at(-1)!.entries.find((e) => e.binding === 1)!.resource).toEqual({ name: "hilight" });
  });

  it("still skips a quad whose only map is loading", () => {
    const { device, groups, encoder } = fakeDevice();
    const renderer = new GpuGuiRenderer(device);
    renderer.textureFor = () => null;
    drawOne(renderer, encoder, null, "hilight");
    drawOne(renderer, encoder, "border", null);
    expect(groups).toHaveLength(0);
  });
});

describe("GUI font atlas sampling", () => {
  it("samples a font atlas nearest and other GUI art filtered", () => {
    const { device, groups, encoder } = fakeDevice();
    const renderer = new GpuGuiRenderer(device);
    const font = { createView: () => ({ name: "font" }) };
    const art = { createView: () => ({ name: "art" }) };
    renderer.textureFor = (name) => (name === "fnt_d16x16" ? font : art) as any;
    renderer.nearestFor = (texture) => texture === (font as any);

    drawOne(renderer, encoder, "fnt_d16x16", null);
    expect(groups.at(-1)!.entries.find((e) => e.binding === 2)!.resource.minFilter).toBe("nearest");
    drawOne(renderer, encoder, "lbl_frame", null);
    expect(groups.at(-1)!.entries.find((e) => e.binding === 2)!.resource.minFilter).toBe("linear");
  });
});
