/**
 * @jest-environment node
 *
 * The scene's prioritized light pool: candidates in reach of the focus,
 * sorted by priority / dynamic type / score, faded in and out, and split into
 * the room, lightmap (dynamic-only) and bump sets static surfaces shade with.
 */
import { afterEach, describe, expect, it } from "@jest/globals";
import { Vector3 } from "@math";
import { createShaderComposer, createFrameUniformsLayout } from "@gpu";
import { GpuLightPool, type PoolLight } from "@engine/render/gpu/GpuLightPool";
import { OdysseyLightSettings } from "@engine/render/OdysseyLightSettings";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";

function light(x: number, options: Partial<{ radius: number; priority: number; dynamicType: number; isFading: boolean; isAmbient: boolean; color: [number, number, number] }> = {}): PoolLight {
  const [r, g, b] = options.color ?? [1, 1, 1];
  return {
    color: { r, g, b },
    radius: options.radius ?? 10,
    priority: options.priority ?? 0,
    dynamicType: options.dynamicType ?? 0,
    isFading: options.isFading ?? false,
    isAmbient: options.isAmbient ?? false,
    getWorldPosition: (out: Vector3) => out.set(x, 0, 2),
  };
}

const origin = { x: 0, y: 0, z: 0 };

afterEach(() => OdysseyLightSettings.reset());

describe("GpuLightPool", () => {
  it("keeps lights in view and not black, nearest first, wherever the focus stands", () => {
    const pool = new GpuLightPool();
    pool.reach = 100;
    // Radius 10: the light at 50 doesn't cover the focus but is still seen.
    const near = light(2), far = light(50), out = light(150), black = light(1, { color: [0, 0, 0] });
    pool.update([far, out, near, black], origin, 0.016);
    expect(pool.bound).toEqual([near, far]);
    expect(pool.room.map((l) => l.light)).toEqual([near, far]);
  });

  it("prefers lower priority values, then dynamic type 1 over 2 over 0", () => {
    const pool = new GpuLightPool();
    const staticLow = light(1, { priority: 1 });
    const dynamic1 = light(3, { priority: 2, dynamicType: 1 });
    const dynamic2 = light(2, { priority: 2, dynamicType: 2 });
    const static2 = light(1, { priority: 2 });
    pool.update([static2, dynamic2, dynamic1, staticLow], origin, 0.016);
    expect(pool.bound).toEqual([staticLow, dynamic1, dynamic2, static2]);
  });

  it("fades a fading light in from zero and drops lights out of view after fading out", () => {
    const pool = new GpuLightPool();
    pool.reach = 50;
    const fading = light(1, { isFading: true });
    pool.update([fading], origin, 0.1);
    expect(pool.fadeOf(fading)).toBeCloseTo(0.3);
    expect(pool.room[0].r).toBeCloseTo(0.3);
    pool.update([fading], origin, 0.15);
    expect(pool.fadeOf(fading)).toBeCloseTo(0.75);
    pool.update([fading], { x: 100, y: 0, z: 0 }, 0.1);
    expect(pool.isBound(fading)).toBe(true);
    expect(pool.fadeOf(fading)).toBeCloseTo(0.45);
    pool.update([fading], { x: 100, y: 0, z: 0 }, 0.2);
    expect(pool.isBound(fading)).toBe(false);
  });

  it("removes lights gone from the scene at once", () => {
    const pool = new GpuLightPool();
    const a = light(1);
    pool.update([a], origin, 0.1);
    pool.update([], origin, 0.1);
    expect(pool.bound).toEqual([]);
  });

  it("caps the pool at the video-quality light count and each set at three", () => {
    OdysseyLightSettings.maxDynamicLights = 2;
    const pool = new GpuLightPool();
    const lights = [light(1), light(2), light(3), light(4)];
    pool.update(lights, origin, 0.1);
    expect(pool.bound).toEqual(lights.slice(0, 2));
    OdysseyLightSettings.maxDynamicLights = 8;
    const wide = new GpuLightPool();
    wide.update(lights, origin, 0.1);
    expect(wide.bound).toHaveLength(4);
    expect(wide.room).toHaveLength(3);
  });

  it("puts dynamic-only lights in the lightmap set, faded on their own channel", () => {
    const pool = new GpuLightPool();
    const dynamic = light(1, { dynamicType: 1 });
    const steady = light(2);
    pool.update([dynamic, steady], origin, 0.1);
    expect(pool.lightmap.map((l) => l.light)).toEqual([dynamic]);
  });

  it("blends the first game's room lights over a second, times their multiplier", () => {
    const pool = new GpuLightPool();
    const bolt = { ...light(1, { dynamicType: 1, isFading: true }), multiplier: 2 };
    pool.update([bolt], origin, 0.25);
    expect(pool.lightmap[0].r).toBeCloseTo(0.5);
    pool.update([bolt], origin, 0.25);
    expect(pool.lightmap[0].r).toBeCloseTo(1);
    // More than three of them all shine.
    pool.update([bolt, ...[2, 3, 4].map((x) => light(x, { dynamicType: 1 }))], origin, 0.1);
    expect(pool.lightmap).toHaveLength(4);
  });

  it("switches the second game's room lights, three at most, without the multiplier", () => {
    const pool = new GpuLightPool();
    pool.switchesRoomLights = true;
    pool.reach = 50;
    const bolt = { ...light(1, { dynamicType: 1, isFading: true }), multiplier: 2 };
    pool.update([bolt], origin, 0.25);
    expect(pool.lightmap[0].r).toBe(1);
    // Out of view it stays at full until its second is up.
    pool.update([bolt], origin, 1);
    pool.update([bolt], { x: 100, y: 0, z: 0 }, 0.5);
    expect(pool.lightmap[0].r).toBe(1);
    pool.update([bolt], { x: 100, y: 0, z: 0 }, 0.6);
    expect(pool.lightmap).toEqual([]);
    pool.update([1, 2, 3, 4].map((x) => light(x, { dynamicType: 1 })), origin, 0.1);
    expect(pool.lightmap).toHaveLength(3);
  });

  it("makes room for a steady light by dropping one that is fading out", () => {
    OdysseyLightSettings.maxDynamicLights = 1;
    const pool = new GpuLightPool();
    const old = light(1, { dynamicType: 1, isFading: true }), steady = light(2, { dynamicType: 1, priority: -1 });
    pool.update([old], origin, 1);
    pool.update([old, steady], origin, 0.1);
    expect(pool.lightmap.map((l) => l.light)).toEqual([steady]);
  });

  it("picks the first non-ambient dynamic light of the top lights as the bump light", () => {
    const pool = new GpuLightPool();
    const ambient = light(1, { dynamicType: 1, isAmbient: true });
    const dynamic = light(2, { dynamicType: 2 });
    pool.update([ambient, dynamic, light(3)], origin, 0.1);
    expect(pool.bump.map((l) => l.light)).toEqual([dynamic]);
  });
});

describe("scene light sets in the shaders", () => {
  it("packs the sets into the frame uniforms", () => {
    const frame = createFrameUniformsLayout();
    expect(frame.get("sceneLights").offset).toBe(320);
    expect(frame.get("bumpLights").offset).toBe(336);
  });

  it("routes lightmapped, room and bumped surfaces to their sets", () => {
    const composer = createShaderComposer();
    const base = { USE_NORMAL: true, USE_UV: true };
    const lightmap = composer.compose(odysseyStaticSource, { ...base, USE_LIGHTMAP: true });
    expect(lightmap).toContain("light_set_irradiance(frame.sceneLights.z, frame.sceneLights.w");
    const room = composer.compose(odysseyStaticSource, { ...base, USE_LIGHTING: true, USE_ROOM_LIGHTS: true });
    expect(room).toContain("light_set_irradiance(frame.sceneLights.x, frame.sceneLights.y");
    expect(room).not.toContain("object_light_irradiance(object,");
    const object = composer.compose(odysseyStaticSource, { ...base, USE_LIGHTING: true });
    const bumped = composer.compose(odysseyStaticSource, { ...base, USE_LIGHTING: true, USE_BUMPMAP: true, BUMPED: true });
    // The bump light shades through the bump map, the object's others on the plain normal.
    expect(bumped).toContain("object_light_irradiance_besides(object, frame.bumpLights.x, frame.bumpLights.y, input.worldPosition, flatNormal)");
    // Lightmapped parts add their own glow; the first game limits the sum to white.
    expect(lightmap).toMatch(/clamp\(surface_emission\(material\) \+ light_set_irradiance/);
    expect(lightmap).toContain("max(irradiance + glow");
    expect(composer.compose(odysseyStaticSource, { ...base, USE_LIGHTMAP: true, USE_LIGHTMAP_CLAMP: true })).toContain("clamp(irradiance + glow");
    expect(bumped).toContain("light_list_index(frame.bumpLights.x, i)");
    expect(object).not.toContain("light_list_index(frame.bumpLights.x, i)");
    expect(object).toContain("object_light_irradiance(object,");
  });
});
