/**
 * @jest-environment node
 *
 * Instanced meshes in @gpu and ARE grass on the WebGPU path: clump geometry,
 * instance packing, shader bindings and per-bin distance LOD.
 */
import { describe, expect, it } from "@jest/globals";
import { Box3, Frustum, Matrix4, Sphere, Vector2, Vector3, WebGPUCoordinateSystem } from "@math";
import { Instances, createShaderComposer, reflectBindings } from "@gpu";
import { GRASS_BLADE_SEGMENTS, GRASS_CLUMP_CARDS } from "@engine/managers/grass/grassHelpers";
import { binGrassPlacements, type GrassBladePlacement } from "@engine/managers/grass/grassPlacement";
import { GRASS_INSTANCE_FLOATS, GpuGrass, GpuGrassCuller, createGrassClumpGeometry, grassTint, packGrassInstances, toHalf } from "@engine/render/gpu/GpuGrass";
import { GRASS_CULL_RANGE_U32S, GRASS_CULL_REACH, collectGrassCullRanges, grassClumpExtent, type GrassCullBin } from "@engine/render/gpu/grassCulling";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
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
    queue: { writeBuffer: (): void => undefined },
  } as unknown as GPUDevice;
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

  it("dispatches one workgroup row per range", () => {
    const calls: unknown[][] = [];
    const pass = {
      setPipeline: (): void => undefined,
      setBindGroup: (): void => undefined,
      dispatchWorkgroups: (...args: unknown[]) => { calls.push(args); },
      end: () => calls.push(["end"]),
    };
    const encoder = { beginComputePass: () => pass } as unknown as GPUCommandEncoder;
    const device = {
      createShaderModule: () => ({}),
      createBindGroupLayout: () => ({}),
      createPipelineLayout: () => ({}),
      createComputePipeline: () => ({}),
    } as unknown as GPUDevice;
    const culler = new GpuGrassCuller(device);
    const busy = { cullWork: { group: {}, ranges: 3, widest: 130 } } as unknown as GpuGrass;
    const idle = { cullWork: null } as unknown as GpuGrass;
    culler.schedule(busy);
    culler.schedule(idle);
    culler.encode(encoder);
    expect(calls).toEqual([[3, 3], ["end"]]);
    calls.length = 0;
    culler.begin();
    culler.encode(encoder);
    expect(calls).toEqual([]);
  });

  it("binds the cull pass's params, ranges, clumps, packed list and draw arguments", () => {
    const bindings = reflectBindings(odysseyGrassCullSource).map((b) => `${b.group}:${b.binding}:${b.name}`).sort();
    expect(bindings).toEqual(["0:0:params", "0:1:ranges", "0:2:source", "0:3:packed", "0:4:drawArgs"]);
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
