/**
 * @jest-environment node
 *
 * The GUI's draws are recorded in a bundle once a frame repeats the one
 * before it, and its vertices are uploaded only when they changed.
 */
import { beforeEach, describe, expect, it } from "@jest/globals";

(globalThis as any).GPUTextureUsage ??= { COPY_SRC: 1, COPY_DST: 2, TEXTURE_BINDING: 4, STORAGE_BINDING: 8, RENDER_ATTACHMENT: 16 };

import { GUI_VERTEX_FLOATS } from "@engine/render/gpu/GpuGUIDrawList";
import { GpuGUIRenderer } from "@engine/render/gpu/GpuGUIRenderer";

const texture = (name: string) => ({ name, createView: () => ({ name }) }) as any;

/** The draws an encoder is given, and what is bound at each. */
function recorder(log: string[]) {
  let pipeline = "", group = "", buffer = "";
  return {
    setVertexBuffer: (_slot: number, b: any) => { buffer = `buffer${b.id}`; },
    setPipeline: (p: any) => { pipeline = p.additive ? "add" : "blend"; },
    setBindGroup: (_i: number, g: any) => { group = g.entries[0].resource.name ?? "blank"; },
    draw: (count: number, _n: number, first: number) => log.push(`${buffer} ${pipeline} ${group} ${first}+${count}`),
    setScissorRect: (...rect: number[]) => log.push(`scissor ${rect.join(",")}`),
  };
}

describe("GUI draws that repeat", () => {
  let direct: string[], drawn: string[], bundles: number, uploads: number;
  let renderer: GpuGUIRenderer;
  let encoder: any;
  const textures = new Map<string, any>();

  beforeEach(() => {
    direct = []; drawn = []; bundles = 0; uploads = 0;
    let buffers = 0;
    const compute = { setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {} };
    const device: any = {
      createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
      createCommandEncoder: () => ({ beginComputePass: () => compute, finish: () => ({}) }),
      createBindGroupLayout: () => ({}), createPipelineLayout: () => ({}), createShaderModule: () => ({}), createSampler: () => ({}),
      createTexture: () => ({ createView: () => ({}) }),
      createBuffer: (d: any) => ({ size: d.size, id: d.label === "gui-vertices" ? buffers++ : -1, destroy() {} }),
      createRenderPipeline: (d: any) => ({ additive: d.fragment.targets[0].blend.color.dstFactor === "one" }),
      createBindGroup: (d: any) => d,
      createRenderBundleEncoder: () => { const log: string[] = []; return { ...recorder(log), finish: () => { bundles++; return log; } }; },
      queue: { writeTexture() {}, submit() {}, writeBuffer: () => { uploads++; } },
    };
    encoder = { beginRenderPass: () => ({ ...recorder(direct), executeBundles: (list: string[][]) => drawn.push(...list.flat()), end() {} }) };
    renderer = new GpuGUIRenderer(device);
    textures.clear();
    for (const name of ["a", "b", "c"]) textures.set(name, texture(name));
    renderer.textureFor = (name) => textures.get(name) ?? null;
    renderer.additiveFor = (t: any) => t.name === "c";
    uploads = 0;
  });

  type Batch = [border: string, first: number, count: number, clip?: number[]];

  /** Encode a frame; what it drew, however it drew it. */
  function frame(batches: Batch[], shade = 0, format = "rgba8unorm"): string[] {
    const list = renderer.list as any;
    list.vertexCount = batches.reduce((n, b) => Math.max(n, b[1] + b[2]), 0);
    list.vertices = new Float32Array(list.vertexCount * GUI_VERTEX_FLOATS).fill(shade);
    list.batches.length = 0;
    for (const [border, first, count, clip] of batches) list.batches.push({ border, highlight: null, first, count, clip: clip ?? null, pixelated: false });
    direct.length = drawn.length = 0;
    renderer.encode(encoder, { color: { width: 64, height: 64, createView: () => ({}) }, format } as any);
    return [...drawn, ...direct];
  }

  const HUD: Batch[] = [["a", 0, 6], ["b", 6, 6], ["c", 12, 6]];
  const HUD_DRAWS = ["buffer0 blend a 0+6", "buffer0 blend b 6+6", "buffer0 add c 12+6"];

  it("draws the same from a bundle as straight to the pass", () => {
    expect(frame(HUD)).toEqual(HUD_DRAWS);
    expect(direct).toHaveLength(3);
    for (let i = 0; i < 5; i++) {
      expect(frame(HUD)).toEqual(HUD_DRAWS);
      expect(direct).toHaveLength(0);
    }
    expect(bundles).toBe(1);
  });

  it("drops the bundle when a draw changes, goes or comes", () => {
    const changes: Batch[][] = [
      [["a", 0, 6], ["b", 6, 12], ["c", 18, 6]],
      [["a", 0, 6], ["a", 6, 6], ["c", 12, 6]],
      [["a", 0, 6], ["b", 6, 6]],
      [...HUD, ["a", 18, 6]],
    ];
    for (const changed of changes) {
      frame(HUD); frame(HUD);
      expect(direct).toHaveLength(0);
      const expected = changed.map(([name, first, count]) => `buffer0 ${name === "c" ? "add" : "blend"} ${name} ${first}+${count}`);
      expect(frame(changed)).toEqual(expected);
      expect(direct).toHaveLength(changed.length);
      expect(frame(changed)).toEqual(expected);
    }
  });

  it("draws a replaced texture at once", () => {
    frame(HUD); frame(HUD);
    textures.set("b", texture("b2"));
    expect(frame(HUD)).toEqual(["buffer0 blend a 0+6", "buffer0 blend b2 6+6", "buffer0 add c 12+6"]);
  });

  it("records again for another target format, and for a larger vertex buffer", () => {
    frame(HUD); frame(HUD);
    frame(HUD, 0, "bgra8unorm");
    expect(bundles).toBe(2);
    const many: Batch[] = [["a", 0, 6000]];
    expect(frame(many)).toEqual(["buffer1 blend a 0+6000"]);
    frame(many);
    expect(frame(HUD)).toEqual(HUD_DRAWS.map((draw) => draw.replace("buffer0", "buffer1")));
  });

  it("clips on the pass, where scissors work", () => {
    const clipped: Batch[] = [["a", 0, 6], ["b", 6, 6, [-1, -1, 0, 0]]];
    for (let i = 0; i < 3; i++) expect(frame(clipped)).toEqual(["buffer0 blend a 0+6", "scissor 0,32,32,32", "buffer0 blend b 6+6"]);
    expect(bundles).toBe(0);
  });

  it("uploads the vertices only when they changed", () => {
    frame(HUD); frame(HUD); frame(HUD);
    expect(uploads).toBe(1);
    frame(HUD, 0.5);
    expect(uploads).toBe(2);
    // Fewer of the same are there already; more are not.
    frame(HUD.slice(0, 2), 0.5);
    expect(uploads).toBe(2);
    frame([...HUD, ["a", 18, 6]], 0.5);
    expect(uploads).toBe(3);
  });
});
