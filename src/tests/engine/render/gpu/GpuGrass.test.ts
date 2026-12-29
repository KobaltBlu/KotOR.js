/**
 * @jest-environment node
 *
 * Instanced meshes in @gpu and ARE grass on the WebGPU path: clump geometry,
 * instance packing, shader bindings and per-bin distance LOD.
 */
import { describe, expect, it } from "@jest/globals";
import { Box3, Frustum, Matrix4, Sphere, Vector2, Vector3, WebGPUCoordinateSystem } from "@math";
import { Instances, type Mesh, createShaderComposer, reflectBindings } from "@gpu";
import { GRASS_BLADE_SEGMENTS, GRASS_CLUMP_CARDS } from "@engine/managers/grass/grassDistribution";
import { binGrassPlacements, layoutRoomGrass, seededRand, type GrassBladePlacement } from "@engine/managers/grass/grassPlacement";
import { GRASS_INSTANCE_FLOATS, GRASS_RENDER_ORDER, GpuGrass, GpuGrassCuller, createGrassClumpGeometry, grassLight, packGrassInstances } from "@engine/render/gpu/GpuGrass";
import { GRASS_CULL_BUCKETS, GRASS_CULL_RANGE_U32S, GRASS_CULL_REACH, collectGrassCullRanges, grassClumpExtent, type GrassCullBin } from "@engine/render/gpu/grassCulling";
import { GpuGrassLean, GRASS_LEAN_SIZE, type GrassWind } from "@engine/render/gpu/GpuGrassLean";
import { toHalf } from "@engine/render/gpu/halfFloat";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import {
  GRASS_DETAIL_HIGH, GRASS_TRIM_BOOST, GRASS_TRIM_CELLS, GRASS_TRIM_MARGIN, GRASS_TRIM_ROWS, GRASS_NEAR_MIP, GRASS_TRIM_TABLES,
  computeGrassSpans, computeGrassTrim, grassDetail, grassTrimTables, grassTrimCoverage,
} from "@engine/render/gpu/grassDetail";
import odysseyGrassSource from "@engine/render/gpu/shaders/odysseyGrass.wgsl";
import odysseyGrassCullSource from "@engine/render/gpu/shaders/odysseyGrassCull.wgsl";

function clump(x: number, y: number, z = 0): GrassBladePlacement {
  const matrix = new Matrix4().makeBasis(new Vector3(2, 0, 0), new Vector3(0, 0, 3), new Vector3(0, -2, 0)).setPosition(x, y, z);
  return { matrix, grassQuads: [0, 1, 3], lightmapUV: new Vector2(0.25, 0.75), seed: 0.5, brightness: 0.9, dryness: 0.1, worldX: x, worldY: y };
}

describe("gust half floats", () => {
  it("encode the values gusts use", () => {
    expect(toHalf(0)).toBe(0);
    expect(toHalf(1)).toBe(0x3c00);
    expect(toHalf(-2)).toBe(0xc000);
    expect(toHalf(0.5)).toBe(0x3800);
    expect(toHalf(65504)).toBe(0x7bff);
    expect(toHalf(1e6)).toBe(0x7c00);
    expect(toHalf(3.75)).toBe(0x4380);
  });
});

describe("instances", () => {
  it("requires a vec4-aligned stride and draws every instance by default", () => {
    expect(() => new Instances(new Float32Array(6), 6)).toThrow();
    const instances = new Instances(new Float32Array(48), 24);
    expect(instances.capacity).toBe(2);
    expect(instances.count).toBe(2);
    instances.markChanged();
    expect(instances.version).toBe(1);
  });
});

describe("grass", () => {
  it("builds crossed, segmented cards for one clump", () => {
    const geometry = createGrassClumpGeometry(1.5);
    const vertices = GRASS_CLUMP_CARDS * (GRASS_BLADE_SEGMENTS + 1) * 2;
    expect(geometry.getAttribute("position")?.array.length).toBe(vertices * 3);
    expect(geometry.getAttribute("quadIdx")?.itemSize).toBe(1);
    expect(geometry.index?.length).toBe(GRASS_CLUMP_CARDS * GRASS_BLADE_SEGMENTS * 6);
    const box = geometry.computeBoundingBox();
    expect(box.max.y).toBeCloseTo(1.5, 6);
  });

  it("packs each clump's basis, root, atlas cells, rank and look", () => {
    const bounds = new Box3();
    const data = packGrassInstances([clump(1, 2, 3), clump(5, 6, 7)], bounds);
    expect(data.length).toBe(2 * GRASS_INSTANCE_FLOATS);
    expect(Array.from(data.slice(0, 12))).toEqual([2, 0, 0, 1, 0, 0, 3, 2, 0, -2, 0, 3]);
    expect(Array.from(data.slice(12, 15))).toEqual([0, 1, 3]);
    expect(data[15]).toBe(0);
    expect(data[GRASS_INSTANCE_FLOATS + 15]).toBeGreaterThan(0);
    expect(Array.from(data.slice(16, 19)).map((v) => +v.toFixed(4))).toEqual([0.5, 0.9, 0.1]);
    expect(Array.from(data.slice(20, 22))).toEqual([0.25, 0.75]);
    expect(bounds.min.toArray()).toEqual([1, 2, 3]);
    expect(bounds.max.toArray()).toEqual([5, 6, 7]);
  });

  it("gives off its third colour in TSL and its ambient colour in the area's light in K1", () => {
    expect(grassLight({ ambient: 0, diffuse: 0 })).toEqual({ color: [0, 0, 0], inAmbient: true });
    expect(grassLight({ ambient: 0xffffff }).color).toEqual([1, 1, 1]);
    const tsl = grassLight({ ambient: 0xffffff, diffuse: 0xffffff, emissive: 0x0000ff });
    expect(tsl.inAmbient).toBe(false);
    expect(tsl.color.map((v) => +v.toFixed(3))).toEqual([1, 0, 0]);
  });

  it("adds its own light to the lightmap, and shades roots and clumps only in Enhanced Grass", () => {
    const compose = (defines: Record<string, boolean | number>) => createShaderComposer().compose(odysseyGrassSource, { MAP_BINDING: 0, LEANMAP_BINDING: 2, ...defines });
    expect(compose({})).toContain("min(own + lightmap, vec3<f32>(1.0))");
    expect(compose({})).toContain("color * occlusion");
    expect(compose({ PLAIN_GRASS: true })).not.toContain("color * occlusion");
    expect(reflectBindings(compose({ PLAIN_GRASS: true, USE_LEAN: true })).some((b) => b.name === "leanTexture")).toBe(true);
  });

  it("plants the originals' grass unless Enhanced Grass is on", async () => {
    // One 6 x 4 triangle: 12 square metres.
    const aabb = {
      position: new Vector3(), vertices: [0, 0, 0, 6, 0, 0, 0, 4, 0], textureMap2: "lm", tvectors: [[], [0, 0, 1, 0, 0, 1]],
      grassFaces: [{ a: 0, b: 1, c: 2, normal: new Vector3(0, 0, 1) }],
    } as any;
    const room = { position: new Vector3(100, 0, 5) };
    const look = { density: 4, quadSize: 1, probability: { lowerLeft: 1, lowerRight: 0, upperLeft: 0, upperRight: 0 } };
    const plain = layoutRoomGrass(room, look, aabb)!;
    const blades = plain.bins.flat();
    expect(plain.plain).toBe(true);
    expect(blades).toHaveLength(48);
    for (const blade of blades) {
      const e = blade.matrix.elements;
      // Upright, as wide as the area asks for at the root, 0.8 to 1.2 as tall.
      expect(Math.hypot(e[0], e[1], e[2])).toBeCloseTo(1);
      expect([e[4], e[5]]).toEqual([0, 0]);
      expect(e[6]).toBeGreaterThanOrEqual(0.8);
      expect(e[6]).toBeLessThanOrEqual(1.2);
      expect(blade.lightmapUV.x).toBeCloseTo(e[12] / 6);
    }
    // The same on every visit.
    const key = (list: GrassBladePlacement[]) => list.map((b) => b.matrix.elements[12].toFixed(5)).sort();
    expect(key(layoutRoomGrass(room, look, aabb)!.bins.flat())).toEqual(key(blades));
    expect(layoutRoomGrass(room, look, aabb, true)!.plain).toBe(false);
    // The C runtime's first number after srand(1) is 41.
    expect(seededRand(1)()).toBeCloseTo(0.0041);

    const textures = { load: async (name: string) => ({ name, uploaded: { texture: {} as never, dimension: "2d" } }) } as unknown as GpuTextureCache;
    const grass = (await GpuGrass.create(plain, look, textures, fakeCuller(), null))!;
    const still = { x: 0, y: 0, z: 0 };
    grass.update(new Vector3(100, 0, 5), null, still, null, grassDetail(0, 0));
    expect(grass.drawnCount).toBe(48);
    grass.update(new Vector3(140, 0, 5), null, still, null, grassDetail(2, 2));
    expect(grass.drawnCount).toBe(0);
    expect(createGrassClumpGeometry(1, true).getAttribute("position")!.array.length).toBe(12);
  });

  it("leans near grass into the wind like a slow spring, and lets it come to rest", () => {
    const lean = new GpuGrassLean(fakeDevice());
    const wind = { blowing: true, getGlobalWindNoPoint: () => new Vector3(1, 0, 0), getGlobalWindCapScale: () => 1, getGlobalPointWind: () => new Vector3() } as GrassWind;
    const at = (x: number, y: number) => lean.lean[(y * GRASS_LEAN_SIZE + x) * 2];
    const camera = { x: 16, y: 16, z: 0 };
    lean.update(wind, camera, 1, 0.1);
    expect(at(16, 16)).toBeCloseTo(0.1);
    expect(at(0, 16)).toBe(0);
    for (let i = 0; i < 100; i++) lean.update(wind, camera, 1, 0.1);
    expect(at(16, 16)).toBeCloseTo(1, 3);
    lean.update(wind, camera, 1, 0);
    expect(at(16, 16)).toBeCloseTo(1, 3);
    for (let i = 0; i < 100; i++) lean.update({ ...wind, blowing: false }, camera, 1, 0.1);
    expect(at(16, 16)).toBe(0);
  });

  it("binds instances at group 1 and the grass textures at their slot bindings", () => {
    const source = createShaderComposer().compose(odysseyGrassSource, {
      USE_LIGHTMAP: true, USE_TRAMPLE: true, LIGHTMAP_BINDING: 0, MAP_BINDING: 2, TRAMPLEMAP_BINDING: 4,
    });
    const bindings = reflectBindings(source).filter((b) => b.group > 0).map((b) => `${b.group}:${b.binding}:${b.name}`).sort();
    expect(bindings).toEqual([
      "1:0:instanceParams", "1:1:clumps", "1:2:instanceDraw",
      "2:0:lightmapTexture", "2:1:lightmapSampler", "2:2:mapTexture", "2:3:mapSampler", "2:4:trampleTexture", "2:5:trampleSampler",
    ]);
  });

  it("adds the motion bindings only in its motion vector variant", () => {
    const composer = createShaderComposer();
    const group3 = (defines: Record<string, boolean | number>) => reflectBindings(composer.compose(odysseyGrassSource, { MAP_BINDING: 0, ...defines }))
      .filter((b) => b.group === 3).map((b) => `${b.binding}:${b.name}`).sort();
    expect(group3({})).toEqual([]);
    expect(group3({ MOTION_VECTORS: true })).toEqual(["0:motion", "1:previousModels"]);
  });

  it("draws a thinning prefix of each bin with distance and feeds wind and trample", async () => {
    const placements = Array.from({ length: 50 }, (_, i) => clump(i % 10, Math.floor(i / 10)));
    const layout = { offset: new Vector3(100, 0, 0), bins: binGrassPlacements(placements, 1000) };
    const textures = { load: async (name: string) => ({ name, uploaded: { texture: {} as never, dimension: "2d" } }) } as unknown as GpuTextureCache;
    const grass = (await GpuGrass.create(layout, { quadSize: 1, textureName: "Grass_Dan" }, textures, fakeCuller(), null))!;
    expect(grass.clumpCount).toBe(50);
    expect(grass.material.visible).toBe(true);
    expect(grass.material.defines.USE_TRAMPLE).toBeUndefined();

    grass.update(new Vector3(102, 2, 0), null, { x: 1, y: 0, z: 0 }, null);
    expect(grass.drawnCount).toBe(50);
    expect(grass.material.params[3]).toBe(1);
    grass.update(new Vector3(100 + 80, 0, 0), null, { x: 0, y: 0, z: 0 }, { x: 1, y: 2, z: 64, w: 1 });
    expect(grass.drawnCount).toBeGreaterThan(0);
    expect(grass.drawnCount).toBeLessThan(50);
    expect(Array.from(grass.material.params.slice(7, 11))).toEqual([1, 2, 64, 1]);
    grass.update(new Vector3(100 + 500, 0, 0), null, { x: 0, y: 0, z: 0 }, null);
    expect(grass.drawnCount).toBe(0);
  });

  it("gives up without a grass size or atlas", async () => {
    const layout = { offset: new Vector3(), bins: [[clump(0, 0)]] };
    const none = { load: async (): Promise<null> => null } as unknown as GpuTextureCache;
    expect(await GpuGrass.create(layout, { quadSize: 0 }, none, fakeCuller(), null)).toBeNull();
    expect(await GpuGrass.create(layout, { quadSize: 1 }, none, fakeCuller(), null)).toBeNull();
  });
});

/** A device that hands out inert buffers and records nothing. */
function fakeDevice(): GPUDevice {
  return {
    createBuffer: (descriptor: GPUBufferDescriptor) => ({ size: descriptor.size, destroy: (): void => undefined }),
    createBindGroup: () => ({}),
    createTexture: () => ({ destroy: (): void => undefined, createView: () => ({}) }),
    queue: { writeBuffer: (): void => undefined, writeTexture: (): void => undefined },
  } as unknown as GPUDevice;
}

/** A 64 x 64 atlas (32 x 32 cells): cell 0 one blade at x 10..12, cell 1 empty, cell 2 solid, cell 3 only its top quarter. */
function testAtlas(): Uint8Array {
  const size = 64;
  const alpha = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cell = (x >= 32 ? 1 : 0) + (y >= 32 ? 2 : 0);
      const cx = x % 32;
      const cy = y % 32;
      let a = 0;
      if (cell === 0 && cx >= 10 && cx <= 12) a = 255;
      if (cell === 2) a = 255;
      if (cell === 3 && cy >= 24) a = 200;
      alpha[y * size + x] = a;
    }
  }
  return alpha;
}

function trimSpan(trim: Uint8Array, cell: number, row: number): [number, number] {
  const o = (cell * GRASS_TRIM_ROWS + row) * 4;
  return [trim[o] / 255, trim[o + 1] / 255];
}

function fakeCuller(): GpuGrassCuller {
  return { device: fakeDevice(), layout: {}, schedule: (): void => undefined, unschedule: (): void => undefined } as unknown as GpuGrassCuller;
}

/** A 90 degree camera at the origin looking down -z. */
function frustumAtOrigin(): Frustum {
  const projection = new Matrix4().makePerspective(-1, 1, 1, -1, 1, 1000, WebGPUCoordinateSystem);
  return new Frustum().setFromProjectionMatrix(projection, WebGPUCoordinateSystem);
}

function cullBin(start: number, total: number, x: number, y: number, z: number): GrassCullBin {
  const box = new Box3(new Vector3(x - 1, y - 1, z - 1), new Vector3(x + 1, y + 1, z + 1));
  return { start, total, box, sphere: box.getBoundingSphere(new Sphere()) };
}

describe("grass detail", () => {
  it("maps Low / Medium / High to thinner, trimmed, closer grass, High the full look", () => {
    expect(grassDetail(2, 2)).toEqual(GRASS_DETAIL_HIGH);
    const low = grassDetail(0, 0);
    const medium = grassDetail(1, 1);
    expect(low.density).toBeLessThan(medium.density);
    expect(medium.density).toBeLessThan(1);
    expect(low.distanceScale).toBeLessThan(medium.distanceScale);
    expect(medium.distanceScale).toBeLessThan(1);
    expect(low.trim && medium.trim).toBe(true);
    expect(grassDetail(Number.NaN, 9)).toEqual(GRASS_DETAIL_HIGH);
    expect(grassDetail(-3, 2).density).toBe(low.density);
  });

  it("trims each card row to its atlas cell's visible span, with margin", () => {
    const trim = computeGrassTrim(testAtlas(), 64, 64, 0.4);
    expect(trim.length).toBe(GRASS_TRIM_ROWS * GRASS_TRIM_CELLS * 4);
    for (let r = 0; r < GRASS_TRIM_ROWS; r++) {
      const [start, end] = trimSpan(trim, 0, r);
      expect(start).toBeLessThanOrEqual(10 / 32);
      expect(start).toBeGreaterThanOrEqual((10 - GRASS_TRIM_MARGIN - 1) / 32);
      expect(end).toBeGreaterThanOrEqual(13 / 32);
      expect(end).toBeLessThanOrEqual((13 + GRASS_TRIM_MARGIN + 1) / 32);
      // Empty cell: nothing to draw.
      expect(trimSpan(trim, 1, r)[0]).toBeGreaterThan(trimSpan(trim, 1, r)[1]);
      expect(trimSpan(trim, 2, r)).toEqual([0, 1]);
    }
    // Only the top quarter of cell 3 draws: the bottom rows collapse.
    expect(trimSpan(trim, 3, 0)[0]).toBeGreaterThan(trimSpan(trim, 3, 0)[1]);
    expect(trimSpan(trim, 3, 1)[0]).toBeGreaterThan(trimSpan(trim, 3, 1)[1]);
    expect(trimSpan(trim, 3, GRASS_TRIM_ROWS - 1)).toEqual([0, 1]);
    const coverage = grassTrimCoverage(trim);
    expect(coverage).toBeGreaterThan(0.25);
    expect(coverage).toBeLessThan(0.6);
  });

  it("keeps every texel that can pass the alpha test inside the spans of the rows around it", () => {
    const size = 128;
    const cell = size / 2;
    let seed = 7;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const alpha = new Uint8Array(size * size);
    for (let i = 0; i < alpha.length; i++) alpha[i] = random() < 0.03 ? Math.floor(random() * 256) : 0;
    const alphaTest = 0.4;
    const trim = computeGrassTrim(alpha, size, size, alphaTest);
    const threshold = (alphaTest / GRASS_TRIM_BOOST) * 255;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (alpha[y * size + x] < threshold) continue;
        const c = (x >= cell ? 1 : 0) + (y >= cell ? 2 : 0);
        const band = Math.min(GRASS_TRIM_ROWS - 2, Math.floor(((y % cell) / cell) * (GRASS_TRIM_ROWS - 1)));
        for (const row of [band, band + 1]) {
          const [start, end] = trimSpan(trim, c, row);
          expect(start).toBeLessThanOrEqual((x % cell) / cell);
          expect(end).toBeGreaterThanOrEqual(((x % cell) + 1) / cell);
        }
      }
    }
  });

  it("holds everything the shader can draw at the mips a full table covers", () => {
    const size = 64;
    const cell = size / 2;
    const alphaTest = 0.4;
    let seed = 11;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    // Sparse, soft texels: many only pass once a mip's boost is added.
    const alpha = Uint8Array.from({ length: size * size }, () => (random() < 0.12 ? Math.floor(random() * 256) : 0));
    const mips: { data: ArrayLike<number>; size: number }[] = [{ data: alpha, size }];
    while (mips[mips.length - 1].size > 1) {
      const { data, size: w } = mips[mips.length - 1];
      const half = w / 2;
      mips.push({ size: half, data: Float32Array.from({ length: half * half }, (_, i) => {
        const x = (i % half) * 2, y = Math.floor(i / half) * 2;
        return (data[y * w + x] + data[y * w + x + 1] + data[(y + 1) * w + x] + data[(y + 1) * w + x + 1]) / 4;
      }) });
    }
    const bilinear = (mip: number, u: number, v: number) => {
      const { data, size: w } = mips[mip];
      const x = u * w - 0.5, y = v * w - 0.5, fx = x - Math.floor(x), fy = y - Math.floor(y);
      const at = (i: number, j: number) => data[Math.max(0, Math.min(w - 1, Math.floor(y) + j)) * w + Math.max(0, Math.min(w - 1, Math.floor(x) + i))];
      return ((at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy) / 255;
    };
    for (const lastMip of [0, GRASS_NEAR_MIP, Infinity]) {
      const table = computeGrassSpans(alpha, size, size, alphaTest, lastMip);
      let drawn = 0;
      for (let i = 0; i < 40000; i++) {
        const u = random(), v = random();
        const lod = random() * Math.min(lastMip, mips.length - 1);
        const low = Math.floor(lod), high = Math.min(mips.length - 1, low + 1);
        const texel = bilinear(low, u, v) * (1 - (lod - low)) + bilinear(high, u, v) * (lod - low);
        if (texel * (1 + lod * 0.25) < alphaTest) continue;
        drawn++;
        const c = (u >= 0.5 ? 1 : 0) + (v >= 0.5 ? 2 : 0);
        const cu = (u * size) % cell / cell, along = ((v * size) % cell / cell) * GRASS_BLADE_SEGMENTS;
        const row = Math.min(GRASS_BLADE_SEGMENTS - 1, Math.floor(along));
        const [a0, a1] = trimSpan(table, c, row), [b0, b1] = trimSpan(table, c, row + 1);
        const f = along - row;
        expect(cu).toBeGreaterThanOrEqual(a0 + (b0 - a0) * f - 1e-6);
        expect(cu).toBeLessThanOrEqual(a1 + (b1 - a1) * f + 1e-6);
      }
      expect(drawn).toBeGreaterThan(100);
    }
  });

  it("still leaves out the empty parts of a card, more so up close", () => {
    const near = computeGrassSpans(testAtlas(), 64, 64, 0.4, GRASS_NEAR_MIP);
    const any = computeGrassSpans(testAtlas(), 64, 64, 0.4, Infinity);
    expect(grassTrimCoverage(near)).toBeLessThan(grassTrimCoverage(any));
    // A finer upload boosts faint texels further, so never trims closer.
    expect(grassTrimCoverage(computeGrassSpans(testAtlas(), 64, 64, 0.4, 1, 2))).toBeGreaterThanOrEqual(grassTrimCoverage(computeGrassSpans(testAtlas(), 64, 64, 0.4, 1)));
    // The blade at 10..12 of 32 with half a texel of filtering.
    const [start, end] = trimSpan(computeGrassSpans(testAtlas(), 64, 64, 0.4, 0), 0, 2);
    expect(start).toBeCloseTo(9.5 / 32, 2);
    expect(end).toBeCloseTo(13.5 / 32, 2);
  });

  it("stacks the tables the way the shader looks them up", () => {
    const tables = grassTrimTables(testAtlas(), 64, 64, 0.4);
    const length = GRASS_TRIM_ROWS * GRASS_TRIM_CELLS * 4;
    expect(tables.length).toBe(GRASS_TRIM_TABLES * length);
    expect(tables.slice(0, length)).toEqual(computeGrassSpans(testAtlas(), 64, 64, 0.4, GRASS_NEAR_MIP));
    expect(tables.slice(length, length * 2)).toEqual(computeGrassSpans(testAtlas(), 64, 64, 0.4, Infinity));
    expect(tables.slice(length * 2)).toEqual(computeGrassTrim(testAtlas(), 64, 64, 0.4));
    expect(odysseyGrassSource).toContain(`const GRASS_CELLS = ${GRASS_TRIM_CELLS};`);
    expect(odysseyGrassSource).toContain(`const GRASS_NEAR_MIP = ${GRASS_NEAR_MIP};`);
    expect(odysseyGrassSource).toContain(`const GRASS_ROWS = ${GRASS_TRIM_ROWS};`);
  });

  it("slides trimmed vertices along their own card, never past its edges", () => {
    const quadSize = 1.7;
    const geometry = createGrassClumpGeometry(quadSize);
    const positions = geometry.getAttribute("position")!.array;
    const uvs = geometry.getAttribute("uv")!.array;
    const quadIdx = geometry.getAttribute("quadIdx")!.array;
    const vertex = (i: number) => new Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
    for (let v = 0; v < quadIdx.length; v++) {
      // The other edge vertex of the same row.
      const pair = v % 2 === 0 ? v + 1 : v - 1;
      const sideA = uvs[v * 2];
      const t = uvs[v * 2 + 1];
      for (const side of [0, 0.2, 0.55, 1]) {
        // As the vertex shader moves it (identity basis).
        const angle = quadIdx[v] * (Math.PI / GRASS_CLUMP_CARDS);
        const shift = quadSize * 0.5 * (1 - 0.12 * t) * 2 * (side - sideA);
        const moved = vertex(v).add(new Vector3(Math.cos(angle), 0, Math.sin(angle)).multiplyScalar(shift));
        // Where the untrimmed card has that side.
        const p0 = sideA === 0 ? vertex(v) : vertex(pair);
        const p1 = sideA === 0 ? vertex(pair) : vertex(v);
        const expected = p0.clone().lerp(p1, side);
        expect(moved.distanceTo(expected)).toBeLessThan(1e-5);
      }
    }
  });

  it("binds the trim tables at their slot and only trims closer, thins and pulls in when asked", async () => {
    const source = createShaderComposer().compose(odysseyGrassSource, { USE_TRIM: true, MAP_BINDING: 0, TRIMMAP_BINDING: 2 });
    const bindings = reflectBindings(source).filter((b) => b.group === 2).map((b) => `${b.binding}:${b.name}`).sort();
    expect(bindings).toEqual(["0:mapTexture", "1:mapSampler", "2:trimTexture"]);

    const placements = Array.from({ length: 200 }, (_, i) => clump(i % 20, Math.floor(i / 20)));
    const layout = { offset: new Vector3(), bins: binGrassPlacements(placements, 1000) };
    const textures = {
      load: async (name: string) => ({ name, uploaded: { texture: {} as never, dimension: "2d" } }),
      alpha: async () => ({ width: 64, height: 64, alpha: testAtlas() }),
    } as unknown as GpuTextureCache;
    const grass = (await GpuGrass.create(layout, { quadSize: 1 }, textures, fakeCuller(), null))!;
    expect(grass.material.defines.USE_TRIM).toBe(true);
    const params = grass.material.params;
    const camera = new Vector3(5, 5, 0);
    grass.update(camera, null, { x: 0, y: 0, z: 0 }, null);
    expect([params[2], params[15], params[16]]).toEqual([0, 1, 1]);
    expect(grass.drawnCount).toBe(200);
    grass.update(camera, null, { x: 0, y: 0, z: 0 }, null, grassDetail(0, 2));
    expect(params[2]).toBe(1);
    expect(params[15]).toBe(0.5);
    expect(grass.drawnCount).toBeLessThan(200 * 0.65);
    // 60 m away High still draws some grass; Low draw distance ends it at 55 m.
    const far = new Vector3(5, 5 + 60, 0);
    grass.update(far, null, { x: 0, y: 0, z: 0 }, null, grassDetail(2, 2));
    const fullDistance = grass.drawnCount;
    grass.update(far, null, { x: 0, y: 0, z: 0 }, null, grassDetail(2, 0));
    expect(params[16]).toBe(2);
    expect(fullDistance).toBeGreaterThan(0);
    expect(grass.drawnCount).toBe(0);
  });
});

describe("grass culling", () => {
  it("hands the cull pass each in-view bin's LOD prefix", () => {
    const bins = [cullBin(0, 100, 0, 0, -10), cullBin(100, 40, 0, 0, -80), cullBin(140, 60, 0, 0, 15), cullBin(200, 10, 0, 0, -500)];
    const out = new Uint32Array(bins.length * GRASS_CULL_RANGE_U32S);
    const camera = new Vector3();
    const all = collectGrassCullRanges(bins, camera, null, out);
    // Near bin whole, far bin thinned, the bin past the LOD dropped; behind the camera still counts without a frustum.
    expect(all.ranges).toBe(3);
    expect(Array.from(out.slice(0, 2))).toEqual([0, 100]);
    expect(out[4]).toBe(100);
    expect(out[5]).toBeGreaterThan(0);
    expect(out[5]).toBeLessThan(40);
    expect(Array.from(out.slice(8, 10))).toEqual([140, 60]);
    expect(all.candidates).toBe(100 + out[5] + 60);
    expect(all.widest).toBe(100);

    const seen = collectGrassCullRanges(bins, camera, frustumAtOrigin(), out);
    expect(seen.ranges).toBe(2);
    expect(Array.from(out.slice(0, 2))).toEqual([0, 100]);
    expect(out[4]).toBe(100);
    expect(seen.candidates).toBe(100 + out[5]);
  });

  it("never culls a vertex the bend and LOD widening can reach", () => {
    const quadSize = 1.3;
    const geometry = createGrassClumpGeometry(quadSize);
    const positions = geometry.getAttribute("position")!.array;
    // A sheared, scaled basis: blades lean and stretch.
    const right = new Vector3(0.9, 0.2, 0);
    const forward = new Vector3(-0.1, 1.1, 0.05);
    const upAxis = new Vector3(0.15, -0.1, 1.4);
    const reach = grassClumpExtent(quadSize, right.length(), upAxis.length(), forward.length()) * GRASS_CULL_REACH;
    const up = upAxis.clone().normalize();
    let furthest = 0;
    for (const widen of [1, 1.7]) {
      for (let k = 0; k < 24; k++) {
        const angle = 1.45 * (k % 6) / 5;
        const heading = (k / 24) * Math.PI * 2;
        for (let v = 0; v < positions.length / 3; v++) {
          const offset = right.clone().multiplyScalar(positions[v * 3])
            .addScaledVector(upAxis, positions[v * 3 + 1])
            .addScaledVector(forward, positions[v * 3 + 2]);
          const h = offset.dot(up);
          const across = offset.clone().addScaledVector(up, -h).multiplyScalar(widen);
          const t = positions[v * 3 + 1] / quadSize;
          // As the vertex shader bends: an arc in the bend plane, curved from the tip or the base.
          const dir = new Vector3(Math.cos(heading), Math.sin(heading), 0);
          dir.addScaledVector(up, -dir.dot(up)).addScalar(1e-5).normalize();
          for (const curve of [t, Math.sqrt(t)]) {
            const a = angle * curve;
            const world = across.clone().addScaledVector(dir, h * Math.sin(a)).addScaledVector(up, h * Math.cos(a));
            furthest = Math.max(furthest, world.length());
          }
        }
      }
    }
    expect(furthest).toBeGreaterThan(0);
    expect(furthest).toBeLessThanOrEqual(reach);
  });

  it("sorts every room's clumps in three steps, one workgroup row per range", () => {
    const calls: unknown[][] = [];
    const pass = {
      setPipeline: (): void => undefined,
      setBindGroup: (): void => undefined,
      dispatchWorkgroups: (...args: unknown[]) => { calls.push(args); },
      end: () => calls.push(["end"]),
    };
    const encoder = { beginComputePass: () => pass, clearBuffer: (buffer: string) => { calls.push(["clear", buffer]); } } as unknown as GPUCommandEncoder;
    const device = {
      createShaderModule: () => ({}),
      createBindGroupLayout: () => ({}),
      createPipelineLayout: () => ({}),
      createComputePipeline: () => ({}),
    } as unknown as GPUDevice;
    const culler = new GpuGrassCuller(device);
    const busy = { cullWork: { group: {}, buckets: "busy", ranges: 3, widest: 130 } } as unknown as GpuGrass;
    const idle = { cullWork: null } as unknown as GpuGrass;
    culler.schedule(busy);
    culler.schedule(idle);
    culler.encode(encoder);
    // Count, find where each bucket starts, place.
    expect(calls).toEqual([["clear", "busy"], [3, 3], [1], [3, 3], ["end"]]);
    calls.length = 0;
    culler.begin();
    culler.encode(encoder);
    expect(calls).toEqual([]);
  });

  it("binds the cull pass's params, ranges, clumps, packed list and draw arguments", () => {
    const bindings = reflectBindings(odysseyGrassCullSource).map((b) => `${b.group}:${b.binding}:${b.name}`).sort();
    expect(bindings).toEqual(["0:0:params", "0:1:ranges", "0:2:source", "0:3:packed", "0:4:drawArgs", "0:5:buckets", "0:6:bucketOf"]);
    expect(odysseyGrassCullSource).toContain(`const BUCKETS = ${GRASS_CULL_BUCKETS};`);
  });

  it("draws rooms after other solid meshes, the nearest first", async () => {
    const textures = { load: async (name: string) => ({ name, uploaded: { texture: {} as never, dimension: "2d" } }) } as unknown as GpuTextureCache;
    const room = async (x: number) => (await GpuGrass.create({ offset: new Vector3(x, 0, 0), bins: binGrassPlacements([clump(0, 0), clump(2, 0)], 1000) }, { quadSize: 1 }, textures, fakeCuller(), null))!;
    const rooms = [await room(40), await room(0)];
    const order = (camera: Vector3) => rooms.map((grass) => {
      grass.update(camera, null, { x: 0, y: 0, z: 0 }, null);
      return (grass.group.children[0] as Mesh).renderOrder;
    });
    expect(order(new Vector3(1, 0, 0))).toEqual([GRASS_RENDER_ORDER + 39, GRASS_RENDER_ORDER]);
    expect(order(new Vector3(50, 0, 0))).toEqual([GRASS_RENDER_ORDER + 8, GRASS_RENDER_ORDER + 48]);
  });

  it("only offers in-view bins to the cull pass and frees its buffers", async () => {
    const placements = Array.from({ length: 20 }, (_, i) => clump(i % 5, Math.floor(i / 5)));
    const layout = { offset: new Vector3(0, 0, -12), bins: binGrassPlacements(placements, 1000) };
    const textures = { load: async (name: string) => ({ name, uploaded: { texture: {} as never, dimension: "2d" } }) } as unknown as GpuTextureCache;
    const grass = (await GpuGrass.create(layout, { quadSize: 1 }, textures, fakeCuller(), null))!;
    const frustum = frustumAtOrigin();
    grass.update(new Vector3(), frustum, { x: 0, y: 0, z: 0 }, null);
    expect(grass.drawnCount).toBe(20);
    expect(grass.cullWork?.ranges).toBeGreaterThan(0);
    // Turned around: the field is behind the camera.
    const behind = new Frustum().setFromProjectionMatrix(
      new Matrix4().makePerspective(-1, 1, 1, -1, 1, 1000, WebGPUCoordinateSystem).multiply(new Matrix4().makeRotationY(Math.PI)),
      WebGPUCoordinateSystem,
    );
    grass.update(new Vector3(), behind, { x: 0, y: 0, z: 0 }, null);
    expect(grass.drawnCount).toBe(0);
    expect(grass.cullWork).toBeNull();
    grass.update(new Vector3(), frustum, { x: 0, y: 0, z: 0 }, null);
    grass.dispose();
    expect(grass.cullWork).toBeNull();
    expect(grass.drawnCount).toBe(0);
  });
});
