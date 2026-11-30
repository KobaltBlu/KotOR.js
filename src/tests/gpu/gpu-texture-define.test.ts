/**
 * @jest-environment node
 *
 * GpuTextureCache.define: an in-memory image (the Forge texture preview)
 * uploads like a TGA — rows flipped bottom-up, cycle sheets sliced, TXI alpha
 * rules applied — and replaces what was under the name.
 */
import { describe, expect, it, jest } from "@jest/globals";

const uploads: Array<{ label: string; data: Uint8Array; dispose: jest.Mock }> = [];
jest.mock("@gpu", () => {
  const actual = jest.requireActual("@gpu") as Record<string, unknown>;
  return {
    ...actual,
    createTextureFromSource: (_device: unknown, source: { label: string; layers: { data: Uint8Array }[][] }) => {
      const upload = { label: source.label, data: source.layers[0][0].data, dispose: jest.fn() };
      uploads.push(upload);
      return { texture: upload, dimension: "2d", compressed: false, hasAlpha: true };
    },
  };
});

import { TXI } from "@core/resource/TXI";
import { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

function cache(): GpuTextureCache {
  const device = {
    createShaderModule: jest.fn(() => ({})),
    createBindGroupLayout: jest.fn(() => ({})),
    createSampler: jest.fn(() => ({})),
  } as unknown as GPUDevice;
  return new GpuTextureCache(device, true);
}

/** width × height RGBA where each pixel's red is its top-down index. */
function image(width: number, height: number): Uint8Array {
  const pixels = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) { pixels[i * 4] = i; pixels[i * 4 + 3] = 255; }
  return pixels;
}

describe("GpuTextureCache.define", () => {
  it("uploads top-down pixels as bottom-up rows and serves later loads", async () => {
    uploads.length = 0;
    const textures = cache();
    const entry = await textures.define("Preview", image(2, 2), 2, 2, new TXI(""));
    expect(Array.from(uploads[0].data.filter((_, i) => i % 4 === 0))).toEqual([2, 3, 0, 1]);
    expect(await textures.load("preview")).toBe(entry);
    expect(entry?.kind).toBe("tga");
  });

  it("slices a cycle sheet into frames in reading order", async () => {
    uploads.length = 0;
    const entry = await cache().define("sheet", image(2, 2), 2, 2, new TXI("proceduretype cycle\nnumx 2\nnumy 2\nfps 4"));
    expect(entry?.frames.length).toBe(4);
    expect(entry?.frames.map((f) => (f.texture as unknown as { data: Uint8Array }).data[0])).toEqual([0, 1, 2, 3]);
    expect(entry?.fps).toBe(4);
  });

  it("applies TXI blending and disposes the image it replaces", async () => {
    uploads.length = 0;
    const textures = cache();
    await textures.define("p", image(1, 1), 1, 1, new TXI(""));
    const first = uploads[0];
    const additive = await textures.define("p", image(1, 1), 1, 1, new TXI("blending additive"));
    await Promise.resolve();
    expect(first.dispose).toHaveBeenCalled();
    expect(additive?.alpha.additive).toBe(true);
    expect(textures.isAdditive(additive?.uploaded.texture)).toBe(true);
  });
});
