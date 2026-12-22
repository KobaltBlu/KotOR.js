/**
 * @jest-environment node
 *
 * Water Ripples (with Enhanced Water): rings spread from characters standing
 * or walking in the water, at its edge or wading, and faint ambient rings
 * appear on still water near the camera. The rings live in a small ring
 * buffer the water shader reads.
 */
import { describe, expect, it } from "@jest/globals";
import { Geometry, Material, Mesh, Node, createShaderComposer } from "@gpu";
import {
  WATER_RIPPLE_CAPACITY, WATER_RIPPLE_FLOATS, WaterRipples, WaterSurfaces, worldUnitsPerUV,
} from "@engine/render/gpu/GpuWaterRipples";
import { INI_WATER_RIPPLES, waterRipplesEnabled } from "@engine/render/gpu/enhancedWaterOption";
import { ENHANCED_GRAPHICS_PRESETS, findEnhancedGraphicsOption } from "@engine/render/gpu/enhancedGraphicsOptions";
import { ALL_ENHANCED, GRAPHICS_KEYS, ORIGINAL_GRAPHICS } from "@engine/machinima/graphicsOverrides";
import { WATER_RIPPLE_BYTES } from "@gpu";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";
import odysseyWaterSource from "@engine/render/gpu/shaders/odysseyWater.wgsl";
import softParticlesSource from "@engine/render/gpu/shaders/softParticles.wgsl";

/** A 10 x 10 square of water at height `z`, as two world-space triangles. */
function square(z: number): Float32Array {
  return new Float32Array([0, 0, z, 10, 0, z, 10, 10, z, 0, 0, z, 10, 10, z, 0, 10, z]);
}

function rings(ripples: WaterRipples): { x: number; y: number; z: number; time: number; strength: number }[] {
  const d = ripples.data;
  const out = [];
  for (let i = 0; i < d[0]; i++) {
    const o = 4 + i * 8;
    out.push({ x: d[o], y: d[o + 1], z: d[o + 2], time: d[o + 3], strength: d[o + 4] });
  }
  return out;
}

const noAmbient = { delta: 0, camera: { x: 5, y: 5, z: 10 } };

describe("water surfaces", () => {
  it("give the height of the water under a point, the nearest within range", () => {
    const surfaces = new WaterSurfaces();
    surfaces.addTriangles(square(1));
    surfaces.addTriangles(square(-4));
    expect(surfaces.heightAt(5, 5, -10, 10, 0.8)).toBeCloseTo(1);
    expect(surfaces.heightAt(5, 5, -10, 0, -3)).toBeCloseTo(-4);
    expect(surfaces.heightAt(5, 5, 2, 10, 2)).toBeNull();
    expect(surfaces.heightAt(15, 5, -10, 10, 0)).toBeNull();
  });

  it("collect visible water meshes in world space, with interleaved positions", () => {
    const geometry = new Geometry();
    // x y z u v per vertex: positions every 5 floats.
    geometry.setAttribute("position", new Float32Array([0, 0, 0, 9, 9, 4, 0, 0, 9, 9, 0, 4, 0, 9, 9]), 3, { stride: 20, offset: 0 });
    const water = new Material();
    water.defines.USE_WATER = true;
    const mesh = new Mesh(geometry, water);
    const hidden = new Mesh(geometry, water);
    hidden.visible = false;
    const land = new Mesh(geometry, new Material());
    const room = new Node();
    room.position.set(100, 0, 2);
    room.add(mesh); room.add(hidden); room.add(land);
    const surfaces = new WaterSurfaces();
    surfaces.addRoom(room);
    expect(surfaces.count).toBe(1);
    expect(surfaces.heightAt(101, 1, -10, 10, 2)).toBeCloseTo(2);
    expect(surfaces.heightAt(1, 1, -10, 10, 2)).toBeNull();
  });
});

describe("water flow", () => {
  it("turns a water mesh's UV scroll into world units a second through its tiling", () => {
    const geometry = new Geometry();
    // x y z u v: a 4 x 4 square mapped to one UV tile, so a UV unit spans 4 world units.
    const v = new Float32Array([0, 0, 0, 0, 0, 4, 0, 0, 1, 0, 4, 4, 0, 1, 1, 0, 0, 0, 0, 0, 4, 4, 0, 1, 1, 0, 4, 0, 0, 1]);
    geometry.setAttribute("position", v, 3, { stride: 20, offset: 0 });
    geometry.setAttribute("uv", v, 2, { stride: 20, offset: 12 });
    expect(worldUnitsPerUV(new Mesh(geometry, new Material()))).toBeCloseTo(4);
    const stream = new Material();
    stream.defines.USE_WATER = true;
    const pool = new Material();
    pool.defines.USE_WATER = true;
    const room = new Node();
    room.add(new Mesh(geometry, stream)); room.add(new Mesh(geometry, pool));
    const surfaces = new WaterSurfaces();
    surfaces.scrollOf = (material) => material === stream ? { dx: 0, dy: 0.01 } : null;
    surfaces.addRoom(room);
    // 0.01 of a tile a frame at 60 frames a second, 4 world units a tile.
    expect(surfaces.flows[0]).toBeCloseTo(2.4);
    expect(surfaces.flows[1]).toBe(0);
  });
});

describe("water ripples", () => {
  it("ring from a character walking in the water every so often, at the water's height", () => {
    const surfaces = new WaterSurfaces();
    surfaces.addTriangles(square(1));
    const ripples = new WaterRipples(surfaces);
    const wader = { position: { x: 2, y: 5, z: 0.6 } };
    for (let frame = 0; frame <= 60; frame++) {
      wader.position.x = 2 + frame * 0.02;
      ripples.update({ ...noAmbient, time: frame / 60, sources: [wader] });
    }
    const made = rings(ripples);
    // A ring at once (no speed yet, so a standing ring), then every 0.4 seconds while walking.
    expect(made.length).toBe(3);
    expect(made[0].z).toBeCloseTo(1);
    expect(made[1].strength).toBeCloseTo(0.5);
    expect(made[2].strength).toBeCloseTo(0.5);
  });

  it("ring faintly and rarely from a character standing still in the water", () => {
    const surfaces = new WaterSurfaces();
    surfaces.addTriangles(square(1));
    const ripples = new WaterRipples(surfaces);
    const stander = { position: { x: 5, y: 5, z: 0.9 } };
    for (let frame = 0; frame <= 180; frame++) ripples.update({ ...noAmbient, time: frame / 60, sources: [stander] });
    const made = rings(ripples);
    expect(made.length).toBe(2);
    expect(made[0].strength).toBeCloseTo(0.15);
  });

  it("make no rings for characters on dry ground, under water or far from the camera", () => {
    const surfaces = new WaterSurfaces();
    surfaces.addTriangles(square(1));
    const ripples = new WaterRipples(surfaces);
    const sources = [
      { position: { x: 5, y: 5, z: 1.5 } },
      { position: { x: 5, y: 5, z: -2 } },
      { position: { x: 20, y: 5, z: 1 } },
    ];
    for (let frame = 0; frame < 120; frame++) ripples.update({ delta: 0, camera: { x: 60, y: 5, z: 10 }, time: frame / 60, sources: frame < 60 ? sources.slice(0, 2) : sources.slice(2) });
    expect(rings(ripples)).toHaveLength(0);
  });

  it("add ambient rings on water near the camera that ground does not cover", () => {
    const surfaces = new WaterSurfaces();
    surfaces.addTriangles(square(1));
    let seed = 0;
    const random = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const ripples = new WaterRipples(surfaces, random);
    for (let frame = 0; frame < 120; frame++) ripples.update({ time: frame / 60, delta: 1 / 60, camera: { x: 5, y: 5, z: 3 }, sources: [] });
    const made = rings(ripples);
    expect(made.length).toBeGreaterThan(0);
    for (const ring of made) {
      expect(ring.z).toBeCloseTo(1);
      expect(ring.strength).toBeLessThan(0.25);
    }
    const covered = new WaterRipples(surfaces, random);
    for (let frame = 0; frame < 120; frame++) covered.update({ time: frame / 60, delta: 1 / 60, camera: { x: 5, y: 5, z: 3 }, sources: [], covered: () => true });
    expect(rings(covered)).toHaveLength(0);
  });

  it("keep the newest rings, replacing the oldest", () => {
    const ripples = new WaterRipples(new WaterSurfaces());
    for (let i = 0; i < WATER_RIPPLE_CAPACITY + 5; i++) ripples.emit(i, 0, 0, i, 1);
    expect(ripples.data[0]).toBe(WATER_RIPPLE_CAPACITY);
    const times = rings(ripples).map((ring) => ring.time);
    expect(Math.min(...times)).toBe(5);
    expect(WATER_RIPPLE_FLOATS * 4).toBe(WATER_RIPPLE_BYTES);
    ripples.clear();
    expect(ripples.data[0]).toBe(0);
  });
});

describe("Water Ripples option and shader", () => {
  it("is off unless the INI turns it on, and on in the presets that turn everything on", () => {
    const ini = (value: unknown) => ({ getProperty: (key: string) => (key === INI_WATER_RIPPLES ? value : undefined) });
    expect(waterRipplesEnabled(ini(undefined))).toBe(false);
    expect(waterRipplesEnabled(ini("1"))).toBe(true);
    expect(findEnhancedGraphicsOption(INI_WATER_RIPPLES)!.defaultValue).toBe(0);
    const byName = (name: string) => ENHANCED_GRAPHICS_PRESETS.find((p) => p.name === name)!.values[INI_WATER_RIPPLES];
    expect(byName("Original")).toBe(0);
    expect(byName("Ultra")).toBe(1);
    expect(GRAPHICS_KEYS.waterRipples).toBe(INI_WATER_RIPPLES);
    expect(ALL_ENHANCED.waterRipples).toBe(1);
    expect(ORIGINAL_GRAPHICS.waterRipples).toBe(0);
  });

  it("bends enhanced water's normal with the rings", () => {
    const composer = createShaderComposer();
    composer.register("odyssey_soft_particles", softParticlesSource);
    composer.register("odyssey_water", odysseyWaterSource);
    const source = composer.compose(odysseyStaticSource, {
      USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_BUMPMAP: true, USE_WATER: true, USE_WATER_ENHANCED: true, BUMPMAP_BINDING: 0, MAP_BINDING: 2,
    });
    expect(source).toContain("@group(0) @binding(11) var<uniform> waterRipples: WaterRipples;");
    expect(source.indexOf("let ripples = water_ripple_slope(position, time);")).toBeLessThan(source.indexOf("surface.normal = normalize("));
  });
});
