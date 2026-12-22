/**
 * @jest-environment node
 *
 * Glass reflects only while some of it draws: the forward pass wraps each
 * glass draw in an occlusion query, and a window that drew nothing (behind
 * a wall) costs no reflection pass.
 */
import { describe, expect, it } from "@jest/globals";
import { Mesh, OcclusionQueryPool } from "@gpu";
import { GLASS_LINGER_FRAMES, glassShows } from "@engine/render/gpu/GpuPlanarReflections";

/** A device whose read-back buffer maps to `results`. */
function device(results: bigint[]) {
  const calls: string[] = [];
  const buffer = () => ({
    destroy() {},
    unmap() {},
    mapAsync: () => Promise.resolve(),
    getMappedRange: (_offset: number, size: number) => new BigUint64Array(results).buffer.slice(0, size),
  });
  return {
    calls,
    gpu: {
      createQuerySet: () => ({ destroy() {} }),
      createBuffer: buffer,
    } as unknown as GPUDevice,
    encoder: {
      resolveQuerySet: (_set: unknown, first: number, count: number) => { calls.push(`resolve ${first} ${count}`); },
      copyBufferToBuffer: () => { calls.push('copy'); },
    } as unknown as GPUCommandEncoder,
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("OcclusionQueryPool", () => {
  it("knows nothing until a frame is read back", () => {
    const pool = new OcclusionQueryPool(device([]).gpu);
    expect(pool.samples({})).toBeUndefined();
  });

  it("reads which queried meshes drew, and anything not queried as not drawn", async () => {
    const { gpu, encoder, calls } = device([1n, 0n]);
    const pool = new OcclusionQueryPool(gpu);
    const shown = {}, hidden = {}, culled = {};
    expect(pool.index(shown)).toBe(0);
    expect(pool.index(hidden)).toBe(1);
    pool.resolve(encoder);
    expect(calls).toEqual(["resolve 0 2", "copy"]);
    pool.readBack();
    // While the results are read no new queries go out.
    expect(pool.available).toBe(false);
    expect(pool.index(shown)).toBeUndefined();
    await flush();
    expect(pool.available).toBe(true);
    expect(pool.samples(shown)).toBe(1);
    expect(pool.samples(hidden)).toBe(0);
    expect(pool.samples(culled)).toBe(0);
  });

  it("reads a frame that queried nothing as nothing drawn", async () => {
    const { gpu, encoder } = device([1n]);
    const pool = new OcclusionQueryPool(gpu);
    const glass = {};
    pool.index(glass);
    pool.resolve(encoder);
    pool.readBack();
    await flush();
    expect(pool.samples(glass)).toBe(1);
    // Next frame the glass was culled: nothing was queried.
    pool.resolve(encoder);
    pool.readBack();
    expect(pool.samples(glass)).toBe(0);
  });
});

describe("glassShows", () => {
  const mesh = {} as Mesh;
  const results = (value: number | undefined) => ({ samples: () => value });

  it("reflects all glass until the first results come back", () => {
    expect(glassShows(mesh, results(undefined), new Map(), 1)).toBe(true);
    expect(glassShows(mesh, null, new Map(), 1)).toBe(true);
  });

  it("reflects glass that drew, and lets go a little after it is hidden", () => {
    const seen = new Map<Mesh, number>();
    expect(glassShows(mesh, results(0), seen, 1)).toBe(false);
    expect(glassShows(mesh, results(1), seen, 2)).toBe(true);
    expect(glassShows(mesh, results(0), seen, 2 + GLASS_LINGER_FRAMES)).toBe(true);
    expect(glassShows(mesh, results(0), seen, 3 + GLASS_LINGER_FRAMES)).toBe(false);
  });
});
