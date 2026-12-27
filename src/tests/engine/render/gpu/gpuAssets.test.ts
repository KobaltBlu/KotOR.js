/**
 * @jest-environment node
 *
 * Phase 4 asset pieces that run without a GPU: TGA decoding, BC decoding,
 * range allocation, the geometry pool's suballocation, texture uploads and
 * the static Odyssey mesh layout.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { decodeTGA } from "@core/utility/TGADecoder";
import {
  decodeBC, bcLevelBytes, RangeAllocator, GeometryPool, Geometry, createTextureFromSource,
  canUploadCompressed, fullMipCount, createShaderComposer, reflectVertexInputs, reflectBindings,
} from "@gpu";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";
import { interleaveStaticVertices } from "@engine/render/gpu/GpuModelBuilder";
import { arrangeCubeFaces } from "@engine/render/gpu/GpuTextureCache";

function tgaHeader(type: number, width: number, height: number, bpp: number, descriptor: number, colormap?: { length: number; size: number }): number[] {
  return [0, colormap ? 1 : 0, type, 0, 0, colormap?.length ?? 0, 0, colormap?.size ?? 0, 0, 0, 0, 0, width & 255, width >> 8, height & 255, height >> 8, bpp, descriptor];
}

describe("decodeTGA", () => {
  // 2x2: file rows bottom-up (origin BL). Pixels BGR(A).
  const bl = [255, 0, 0, 0, 255, 0, /* row 2 */ 0, 0, 255, 255, 255, 255];

  it("keeps bottom-left origin rows as stored (row 0 = bottom)", () => {
    const tga = decodeTGA(new Uint8Array([...tgaHeader(2, 2, 2, 24, 0), ...bl]));
    expect(Array.from(tga.data.subarray(0, 4))).toEqual([0, 0, 255, 255]); // first stored pixel was blue (BGR 255,0,0)
    expect(Array.from(tga.data.subarray(8, 12))).toEqual([255, 0, 0, 255]);
    expect(tga.hasAlpha).toBe(false);
  });

  it("flips top-left origin into bottom-up rows", () => {
    const tga = decodeTGA(new Uint8Array([...tgaHeader(2, 2, 2, 24, 0x20), ...bl]));
    // The first stored row is now the top: it lands in row 1.
    expect(Array.from(tga.data.subarray(8, 12))).toEqual([0, 0, 255, 255]);
    expect(Array.from(tga.data.subarray(0, 4))).toEqual([255, 0, 0, 255]);
  });

  it("decodes RLE true colour with alpha", () => {
    // One run packet of 4 identical pixels.
    const tga = decodeTGA(new Uint8Array([...tgaHeader(10, 2, 2, 32, 8), 0x83, 10, 20, 30, 40]));
    expect(Array.from(tga.data)).toEqual([30, 20, 10, 40, 30, 20, 10, 40, 30, 20, 10, 40, 30, 20, 10, 40]);
    expect(tga.hasAlpha).toBe(true);
  });

  it("decodes colour-mapped and greyscale images", () => {
    const indexed = decodeTGA(new Uint8Array([...tgaHeader(1, 2, 1, 8, 0, { length: 2, size: 24 }), 0, 0, 255, 0, 255, 0, 1, 0]));
    expect(Array.from(indexed.data)).toEqual([0, 255, 0, 255, 255, 0, 0, 255]);
    const grey = decodeTGA(new Uint8Array([...tgaHeader(3, 2, 1, 8, 0), 7, 200]));
    expect(Array.from(grey.data)).toEqual([7, 7, 7, 255, 200, 200, 200, 255]);
  });

  it("splits 1x6 strips into cube faces", () => {
    const pixels = Array.from({ length: 6 }, (_, f) => [f, f, f]).flat();
    const tga = decodeTGA(new Uint8Array([...tgaHeader(2, 1, 6, 24, 0), ...pixels]));
    expect(tga.faces).toHaveLength(6);
    expect(tga.faces!.map((f) => f[0])).toEqual([0, 1, 2, 3, 4, 5]);
  });
});

describe("arrangeCubeFaces", () => {
  it("swaps the first two pictures and turns each the way the games do", () => {
    // Each 2x2 picture numbers its pixels f0 f1 / f2 f3 in stored order.
    const pictures = Array.from({ length: 6 }, (_, f) => new Uint8Array([0, 1, 2, 3].flatMap((i) => [f * 10 + i, 0, 0, 255])));
    const sides = arrangeCubeFaces(pictures, 2).map((side) => [0, 4, 8, 12].map((at) => side[at]));
    expect(sides).toEqual([
      [12, 10, 13, 11],
      [1, 3, 0, 2],
      [20, 21, 22, 23],
      [33, 32, 31, 30],
      [43, 42, 41, 40],
      [50, 51, 52, 53],
    ]);
  });
});

describe("decodeBC", () => {
  it("decodes a solid BC1 block and treats 3-colour black as opaque by default", () => {
    // c0 = c1 = pure red (0xF800): 3-colour mode; indices all 3 (transparent black slot).
    const block = new Uint8Array([0x00, 0xf8, 0x00, 0xf8, 0xff, 0xff, 0xff, 0xff]);
    const opaque = decodeBC("bc1", block, 4, 4);
    expect(Array.from(opaque.subarray(0, 4))).toEqual([0, 0, 0, 255]);
    const cutout = decodeBC("bc1", block, 4, 4, false);
    expect(cutout[3]).toBe(0);
    const solid = decodeBC("bc1", new Uint8Array([0x00, 0xf8, 0x00, 0xf8, 0, 0, 0, 0]), 4, 4);
    expect(Array.from(solid.subarray(60, 64))).toEqual([255, 0, 0, 255]);
  });

  it("decodes BC3 interpolated alpha and clips partial blocks", () => {
    const block = new Uint8Array([255, 0, 0, 0, 0, 0, 0, 0, /* colour */ 0xe0, 0x07, 0xe0, 0x07, 0, 0, 0, 0]);
    const out = decodeBC("bc3", block, 2, 2);
    expect(out.length).toBe(16);
    expect(Array.from(out.subarray(0, 4))).toEqual([0, 255, 0, 255]);
    expect(bcLevelBytes("bc3", 2, 2)).toBe(16);
    expect(bcLevelBytes("bc1", 8, 4)).toBe(16);
  });
});

describe("RangeAllocator", () => {
  it("allocates first-fit, coalesces frees and grows", () => {
    const a = new RangeAllocator(10);
    expect(a.allocate(4)).toBe(0);
    expect(a.allocate(4)).toBe(4);
    expect(a.allocate(4)).toBe(-1);
    a.free(0, 4);
    a.free(4, 4);
    expect(a.freeUnits).toBe(10);
    expect(a.allocate(10)).toBe(0);
    a.grow(20);
    expect(a.allocate(10)).toBe(10);
  });

  it("aligns starts and sizes", () => {
    const a = new RangeAllocator(16, 2);
    expect(a.allocate(3)).toBe(0);
    expect(a.allocate(1)).toBe(4);
  });
});

function fakeDevice() {
  const writes: { label: string; offset: number; size: number }[] = [];
  const copies: { size: number }[] = [];
  const device = {
    createBuffer: jest.fn((d: GPUBufferDescriptor) => ({ label: d.label, size: d.size, destroy: jest.fn() })),
    createTexture: jest.fn((d: GPUTextureDescriptor) => ({ ...d, destroy: jest.fn(), createView: jest.fn() })),
    createCommandEncoder: jest.fn(() => ({ copyBufferToBuffer: (_a: unknown, _b: unknown, _c: unknown, _d: unknown, size: number) => copies.push({ size }), finish: () => ({}) })),
    queue: {
      writeBuffer: jest.fn((buffer: { label: string }, offset: number, data: ArrayBufferView | ArrayBuffer, _o?: number, size?: number) => {
        writes.push({ label: buffer.label, offset, size: size ?? (data as ArrayBufferView).byteLength ?? 0 });
      }),
      writeTexture: jest.fn(),
      submit: jest.fn(),
    },
  };
  return { device: device as unknown as GPUDevice, raw: device, writes, copies };
}

function quad(interleaved: boolean): Geometry {
  const g = new Geometry();
  if (interleaved) {
    const data = new Float32Array(4 * 5);
    g.setAttribute("position", data, 3, { stride: 20, offset: 0 });
    g.setAttribute("uv", data, 2, { stride: 20, offset: 12 });
  } else {
    g.setAttribute("position", new Float32Array(12), 3);
  }
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

describe("GeometryPool", () => {
  it("packs geometries with the same layout into one buffer by baseVertex", () => {
    const { device, writes } = fakeDevice();
    const pool = new GeometryPool(device, 8, 32);
    const a = pool.get(quad(true));
    const b = pool.get(quad(true));
    expect(a.baseVertex).toBe(0);
    expect(b.baseVertex).toBe(4);
    expect(a.attributeBuffers.get("position")).toBe(b.attributeBuffers.get("uv"));
    expect(b.firstIndex).toBe(6);
    expect(writes.find((w) => w.label.startsWith("vertex-pool") && w.offset === 4 * 20)).toBeTruthy();
    // Different layout → different pool.
    const c = pool.get(quad(false));
    expect(c.baseVertex).toBe(0);
    expect(c.attributeBuffers.get("position")).not.toBe(a.attributeBuffers.get("position"));
  });

  it("grows by copying and bumps generation; frees on delete and on revision change", () => {
    const { device, copies } = fakeDevice();
    const pool = new GeometryPool(device, 4, 8);
    const first = quad(true);
    pool.get(first);
    const second = pool.get(quad(true));
    expect(pool.generation).toBeGreaterThan(0);
    expect(copies.length).toBeGreaterThan(0);
    expect(second.baseVertex).toBe(4);
    const before = pool.info().vertexPools[0].free;
    pool.delete(first);
    expect(pool.info().vertexPools[0].free).toBe(before + 4);
    const g = quad(true);
    const r1 = pool.get(g);
    g.setIndex([0, 1, 2]);
    const r2 = pool.get(g);
    expect(r2).not.toBe(r1);
    expect(r2.indexCount).toBe(3);
  });
});

describe("createTextureFromSource", () => {
  const level = (w: number, h: number, bytes: number) => ({ data: new Uint8Array(bytes), width: w, height: h });

  it("keeps aligned BC data compressed and decodes unaligned BC to RGBA8", () => {
    const { device, raw } = fakeDevice();
    const aligned = createTextureFromSource(device, { format: "bc3", width: 8, height: 8, layers: [[level(8, 8, 64), level(4, 4, 16), level(2, 2, 16)]] }, { bc: true });
    expect(aligned.compressed).toBe(true);
    expect(raw.createTexture.mock.calls.at(-1)![0]).toMatchObject({ format: "bc3-rgba-unorm", mipLevelCount: 3 });
    // The 2x2 level is written as one whole 4x4 block.
    expect(raw.queue.writeTexture.mock.calls.at(-1)![3]).toEqual([4, 4, 1]);

    const unaligned = createTextureFromSource(device, { format: "bc1", width: 6, height: 6, layers: [[level(6, 6, 32)]] }, { bc: true });
    expect(unaligned.compressed).toBe(false);
    expect(unaligned.hasAlpha).toBe(false);
    expect(raw.createTexture.mock.calls.at(-1)![0]).toMatchObject({ format: "rgba8unorm" });
    expect(canUploadCompressed({ format: "bc1", width: 8, height: 4, layers: [] }, false)).toBe(false);
  });

  it("keeps a texture marked mipmap 0 at full size only", () => {
    const { device, raw } = fakeDevice();
    Object.assign(device, { createShaderModule: () => ({}), createBindGroupLayout: () => ({}), createSampler: () => ({}) });
    const cache = new GpuTextureCache(device, true) as unknown as { mipmaps: object; upload(name: string, found: object): unknown };
    cache.mipmaps = { generate: (): void => undefined };
    const source = { format: "rgba8", width: 16, height: 16, layers: [[level(16, 16, 16 * 16 * 4)]] };
    const levels = (settings: string) => {
      cache.upload("panel", { source, txi: new TXI(settings), hasAlpha: true, kind: "tga" });
      return (raw.createTexture.mock.calls.at(-1)![0] as { mipLevelCount: number }).mipLevelCount;
    };
    expect(levels("")).toBe(fullMipCount(16, 16));
    expect(levels("mipmap 0")).toBe(1);
  });

  it("generates a full mip chain for single-level uncompressed sources and binds 6 layers as a cube", () => {
    const { device, raw } = fakeDevice();
    const mipmaps = { generate: jest.fn() };
    const faces = Array.from({ length: 6 }, () => [level(16, 16, 16 * 16 * 4)]);
    const cube = createTextureFromSource(device, { format: "rgba8", width: 16, height: 16, layers: faces }, { bc: true, mipmaps: mipmaps as never });
    expect(cube.dimension).toBe("cube");
    expect(raw.createTexture.mock.calls.at(-1)![0]).toMatchObject({ mipLevelCount: fullMipCount(16, 16), size: [16, 16, 6] });
    expect(mipmaps.generate).toHaveBeenCalledTimes(1);
  });
});

describe("static Odyssey meshes", () => {
  it("interleaves position/normal/uv/uv1, reusing uv for missing lightmap uvs", () => {
    const out = interleaveStaticVertices({ vertices: [1, 2, 3, 4, 5, 6], normals: [0, 0, 1, 0, 1, 0], tvectors: [[0.5, 0.25, 1, 0]] });
    expect(Array.from(out)).toEqual([1, 2, 3, 0, 0, 1, 0.5, 0.25, 0.5, 0.25, 4, 5, 6, 0, 1, 0, 1, 0, 1, 0]);
  });

  it("odysseyStatic binds lightmap before map and reads uv1 only with a lightmap", () => {
    const composer = createShaderComposer();
    const both = composer.compose(odysseyStaticSource, { USE_UV: true, USE_MAP: true, USE_LIGHTMAP: true, LIGHTMAP_BINDING: 0, MAP_BINDING: 2 });
    expect(reflectVertexInputs(both).map((i) => i.name)).toEqual(["position", "uv", "uv1"]);
    const group2 = reflectBindings(both).filter((b) => b.group === 2).sort((x, y) => x.binding - y.binding).map((b) => [b.binding, b.name]);
    expect(group2).toEqual([[0, "lightmapTexture"], [1, "lightmapSampler"], [2, "mapTexture"], [3, "mapSampler"]]);
    const mapOnly = composer.compose(odysseyStaticSource, { USE_UV: true, USE_MAP: true, MAP_BINDING: 0 });
    expect(reflectBindings(mapOnly).filter((b) => b.group === 2).map((b) => b.binding)).toEqual([0, 1]);
  });
});

import { GpuTextureCache, sliceTGACycle } from "@engine/render/gpu/GpuTextureCache";
import { TXI } from "@core/resource/TXI";
import { Material } from "@gpu";

describe("cycle textures", () => {
  function cycleTxi(numx: number, numy: number, fps = 2): TXI {
    const txi = new TXI("");
    txi.procedureType = 1 as never; // CYCLE
    txi.numx = numx;
    txi.numy = numy;
    txi.fps = fps;
    return txi;
  }

  it("slices a 2x2 sheet: frame 0 is the bottom-left cell for bottom-origin files, top-left otherwise", () => {
    // 2x2 sheet of 1x1 cells, bottom-up rows; red channel = cell id (bottom row 0,1; top row 2,3).
    const data = new Uint8Array([0, 0, 0, 255, 1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255]);
    const txi = cycleTxi(2, 2);
    const { TXIPROCEDURETYPE } = jest.requireActual("@core/enums/graphics/txi/TXIPROCEDURETYPE") as { TXIPROCEDURETYPE: { CYCLE: number } };
    txi.procedureType = TXIPROCEDURETYPE.CYCLE as never;
    const bottom = sliceTGACycle("sheet", data, 2, 2, 0, txi)!;
    expect(bottom.map((f) => f.layers[0][0].data[0])).toEqual([0, 1, 2, 3]);
    const top = sliceTGACycle("sheet", data, 2, 2, 2, txi)!;
    expect(top.map((f) => f.layers[0][0].data[0])).toEqual([2, 3, 0, 1]);
  });

  it("steps frames after 1/fps seconds and resets the accumulator", () => {
    const device = {
      createShaderModule: jest.fn(() => ({})),
      createBindGroupLayout: jest.fn(() => ({})),
      createSampler: jest.fn(() => ({})),
    } as unknown as GPUDevice;
    const cache = new GpuTextureCache(device, true);
    const frames = [0, 1, 2].map((i) => ({ texture: { id: i } as never, dimension: "2d" as const, compressed: false, hasAlpha: true }));
    const entry = { name: "anim", uploaded: frames[0], frames, fps: 2, txi: new TXI(""), alpha: {} as never, kind: "tpc" as const };
    const material = new Material();
    cache.animate(material, entry);
    cache.updateAnimations(0.4);
    expect(material.textures.get("map")).toBeUndefined();
    cache.updateAnimations(0.2); // 0.6 > 0.5
    expect((material.textures.get("map")!.texture as unknown as { id: number }).id).toBe(1);
    cache.updateAnimations(0.3); // accumulator restarted at 0
    expect((material.textures.get("map")!.texture as unknown as { id: number }).id).toBe(1);
    cache.updateAnimations(0.3);
    cache.updateAnimations(0.6);
    expect((material.textures.get("map")!.texture as unknown as { id: number }).id).toBe(0);
  });
});
