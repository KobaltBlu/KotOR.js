/**
 * @jest-environment node
 *
 * Instanced meshes in @gpu and ARE grass on the WebGPU path: clump geometry,
 * instance packing, shader bindings and per-bin distance LOD.
 */
import { describe, expect, it } from "@jest/globals";
import { Box3, Matrix4, Vector2, Vector3 } from "@math";
import { Instances, createShaderComposer, reflectBindings } from "@gpu";
import { GRASS_BLADE_SEGMENTS, GRASS_CLUMP_CARDS } from "@engine/managers/grass/grassHelpers";
import { binGrassPlacements, type GrassBladePlacement } from "@engine/managers/grass/grassPlacement";
import { GRASS_INSTANCE_FLOATS, GpuGrass, createGrassClumpGeometry, grassTint, packGrassInstances, toHalf } from "@engine/render/gpu/GpuGrass";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import odysseyGrassSource from "@engine/render/gpu/shaders/odysseyGrass.wgsl";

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

  it("tints halfway between ARE ambient and diffuse, white when unset", () => {
    expect(grassTint({})).toEqual([1, 1, 1]);
    const [r, g, b] = grassTint({ ambient: 0xff0000, diffuse: 0x0000ff });
    expect([r, g, b].map((v) => +v.toFixed(3))).toEqual([0.5, 0, 0.5]);
  });

  it("binds instances at group 1 and the grass textures at their slot bindings", () => {
    const source = createShaderComposer().compose(odysseyGrassSource, {
      USE_LIGHTMAP: true, USE_TRAMPLE: true, LIGHTMAP_BINDING: 0, MAP_BINDING: 2, TRAMPLEMAP_BINDING: 4,
    });
    const bindings = reflectBindings(source).filter((b) => b.group > 0).map((b) => `${b.group}:${b.binding}:${b.name}`).sort();
    expect(bindings).toEqual([
      "1:0:instanceParams", "1:1:clumps",
      "2:0:lightmapTexture", "2:1:lightmapSampler", "2:2:mapTexture", "2:3:mapSampler", "2:4:trampleTexture", "2:5:trampleSampler",
    ]);
  });

  it("draws a thinning prefix of each bin with distance and feeds wind and trample", async () => {
    const placements = Array.from({ length: 50 }, (_, i) => clump(i % 10, Math.floor(i / 10)));
    const layout = { offset: new Vector3(100, 0, 0), bins: binGrassPlacements(placements, 1000) };
    const textures = { load: async (name: string) => ({ name, uploaded: { texture: {} as never, dimension: "2d" } }) } as unknown as GpuTextureCache;
    const grass = (await GpuGrass.create(layout, { quadSize: 1, textureName: "Grass_Dan" }, textures, null))!;
    expect(grass.clumpCount).toBe(50);
    expect(grass.material.visible).toBe(true);
    expect(grass.material.defines.USE_TRAMPLE).toBeUndefined();

    grass.update(new Vector3(102, 2, 0), { x: 1, y: 0, z: 0 }, null);
    expect(grass.drawnCount).toBe(50);
    expect(grass.material.params[3]).toBe(1);
    grass.update(new Vector3(100 + 80, 0, 0), { x: 0, y: 0, z: 0 }, { x: 1, y: 2, z: 64, w: 1 });
    expect(grass.drawnCount).toBeGreaterThan(0);
    expect(grass.drawnCount).toBeLessThan(50);
    expect(Array.from(grass.material.params.slice(7, 11))).toEqual([1, 2, 64, 1]);
    grass.update(new Vector3(100 + 500, 0, 0), { x: 0, y: 0, z: 0 }, null);
    expect(grass.drawnCount).toBe(0);
  });

  it("gives up without a grass size or atlas", async () => {
    const layout = { offset: new Vector3(), bins: [[clump(0, 0)]] };
    const none = { load: async (): Promise<null> => null } as unknown as GpuTextureCache;
    expect(await GpuGrass.create(layout, { quadSize: 0 }, none, null)).toBeNull();
    expect(await GpuGrass.create(layout, { quadSize: 1 }, none, null)).toBeNull();
  });
});
