/**
 * @jest-environment node
 *
 * Dynamic shadows on the WebGPU path: the shadow map array and its uniform
 * packing, the caster / receiver shaders, shadow camera fitting, the one
 * shadow-casting light and the parts that cast.
 */
import { describe, expect, it } from "@jest/globals";
import { Matrix4, Quaternion, Vector3, Vector4 } from "@math";
import { MAX_SHADOW_MAPS, ShadowMaps, createShaderComposer, reflectBindings, reflectVertexInputs, shaderSources } from "@gpu";
import { OdysseyModelClass } from "@core/enums/odyssey/OdysseyModelClass";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { GpuOdysseyLight } from "@engine/render/gpu/GpuOdysseyModel";
import { GpuLightPool } from "@engine/render/gpu/GpuLightPool";
import { AreaSunLight } from "@engine/render/gpu/GpuSceneLights";
import { buildShadowMesh, castsPartShadow, isShadowCastingModel } from "@engine/render/gpu/GpuModelBuilder";
import { GpuShadowSelector, SHADOW_CASTER_REACH, SHADOW_CASTER_REACH_TSL, castsShadowAt, fitShadowCamera, stageShadows } from "@engine/render/gpu/GpuShadowLights";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";

function fakeDevice() {
  const writes: number[] = [];
  const data: Float32Array[] = [];
  const device = {
    createBuffer: (d: { size: number }) => ({ size: d.size, destroy: (): void => undefined }),
    createTexture: (d: GPUTextureDescriptor) => ({ ...d, width: (d.size as GPUExtent3DDict).width, height: (d.size as GPUExtent3DDict).height, destroy: (): void => undefined, createView: (): object => ({}) }),
    queue: { writeBuffer: (_b: unknown, _o: number, d: ArrayBuffer, _do: number, size: number) => { writes.push(size); data.push(new Float32Array(d.slice(0, size))); } },
  } as unknown as GPUDevice;
  return { device, writes, data };
}

function light(x: number, y: number, z: number, extra: Record<string, unknown> = {}): GpuOdysseyLight {
  const p = new Vector3(x, y, z);
  return new GpuOdysseyLight({ getWorldPosition: (out) => out.copy(p) }, {
    name: "l", nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Light,
    position: new Vector3(), quaternion: new Quaternion(), controllers: new Map(), children: [],
    color: { r: 1, g: 1, b: 1 }, radius: 10, multiplier: 1,
    lightPriority: 1, ambientFlag: 0, dynamicFlag: 1, affectDynamicFlag: 1, fadingLightFlag: 0,
    ...extra,
  } as any);
}

/** Project a world point with a shadow matrix to [uv, depth] like shadows.wgsl. */
function project(m: Matrix4, p: Vector3): [number, number, number] {
  const v = new Vector4(p.x, p.y, p.z, 1).applyMatrix4(m);
  return [v.x / v.w * 0.5 + 0.5, 0.5 - v.y / v.w * 0.5, v.z / v.w];
}

const disc = { x: 0, y: 0, z: 0, radius: 5 };

describe("ShadowMaps", () => {
  it("stages one light with its disc and clamps strength", () => {
    const { device, writes } = fakeDevice();
    const maps = new ShadowMaps(device, 1024);
    maps.begin();
    const m = new Matrix4().makeTranslation(1, 2, 3);
    const staged = { viewProjection: m, position: new Vector3(4, 5, 6), influence: 7, strength: 2, distant: 0.5, disc: { x: 8, y: 9, z: 10, radius: 11 } };
    expect(maps.add(staged)).toBe(0);
    expect(Array.from(maps.viewProjection(0))).toEqual(m.elements);
    expect(maps.read(0)).toEqual([4, 5, 6, 7, 1, 0.5, 0, 0, 8, 9, 10, 11]);
    expect(MAX_SHADOW_MAPS).toBe(1);
    expect(maps.add(staged)).toBe(-1);
    maps.upload();
    expect(writes.at(-1)).toBe((4 + 28) * 4);
    const generation = maps.generation;
    maps.resize(2048);
    expect(maps.generation).toBe(generation + 1);
  });

  it("packs the tuning parameters into the header", () => {
    const { device, data } = fakeDevice();
    const maps = new ShadowMaps(device, 1024);
    maps.begin();
    maps.add({ viewProjection: new Matrix4(), position: new Vector3(), influence: 1, strength: 1, disc });
    Object.assign(maps, { bias: 0.02, tapSpacing: 1 / 256, soft: true });
    maps.upload();
    Array.from(data.at(-1)!.subarray(0, 4)).forEach((v, i) => expect(v).toBeCloseTo([1, 1, 0.02, 1 / 256][i], 6));
  });
});

describe("shadow shaders", () => {
  it("the caster pass reads positions, objects and the shadow data only", () => {
    const source = createShaderComposer().compose(shaderSources.shadow);
    expect(reflectVertexInputs(source).map((i) => i.name)).toEqual(["position"]);
    const groups = reflectBindings(source).map((b) => `${b.group}:${b.binding}:${b.name}`);
    expect(groups).toEqual(expect.arrayContaining(["0:1:objects", "0:4:shadowData", "1:0:shadowPass"]));
  });

  it("draws the soft blur's 25 weights in groups, half black at full strength", () => {
    const source = createShaderComposer().compose(odysseyStaticSource, { USE_NORMAL: true, USE_LIGHTMAP: true, USE_UV: true, USE_SHADOWS: true });
    const listed = source.slice(source.indexOf("array<f32, 28>(") + 15, source.indexOf(");", source.indexOf("array<f32, 28>(")));
    const taps = listed.split(",").map(Number);
    expect(taps).toHaveLength(28);
    expect(taps.slice(25)).toEqual([0, 0, 0]);
    let full = 0;
    for (let row = 0; row < 7; row++) full += (taps.slice(row * 4, row * 4 + 4).reduce((a, b) => a + b) * 0.4 * 0.5) ** 2;
    expect(full).toBeCloseTo(0.5125, 3);
    // The single tap (grass) goes by the same curve: 2.05 x the hard darkness squared.
    expect(2.05 * 0.25).toBeCloseTo(full, 3);
  });

  it("receivers bind the shadow maps only with USE_SHADOWS", () => {
    const composer = createShaderComposer();
    const receiving = reflectBindings(composer.compose(odysseyStaticSource, { USE_NORMAL: true, USE_LIGHTMAP: true, USE_UV: true, USE_SHADOWS: true }));
    expect(receiving.filter((b) => b.group === 0 && b.binding >= 4 && b.binding < 8).map((b) => b.name)).toEqual(["shadowData", "shadowMaps", "shadowSampler"]);
    const plain = reflectBindings(composer.compose(odysseyStaticSource, { USE_NORMAL: true, USE_LIGHTMAP: true, USE_UV: true }));
    expect(plain.some((b) => b.group === 0 && b.binding >= 4 && b.binding < 8)).toBe(false);
  });
});

describe("shadow camera fitting", () => {
  const inside = (m: Matrix4, p: Vector3) => project(m, p).every((n) => n >= 0 && n <= 1);

  it("covers the ground and the wall feet a near light shadows", () => {
    const focus = new Vector3(10, 5, 0);
    const out = fitShadowCamera(new Vector3(12, 5, 4), 10, focus, new Matrix4());
    const reach = Math.sqrt(100 - 16);
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      expect(inside(out, new Vector3(12 + x * reach, 5 + y * reach, 0))).toBe(true);
      expect(inside(out, new Vector3(12 + x * reach, 5 + y * reach, 1.5))).toBe(true);
    }
    // A point between the light and the ground is nearer the light.
    expect(project(out, new Vector3(12, 5, 2))[2]).toBeLessThan(project(out, new Vector3(12, 5, 0))[2]);
  });

  it("covers every caster around the focus under a distant light", () => {
    const focus = new Vector3(100, 50, 3);
    const out = fitShadowCamera(new Vector3(900, -700, 600), 2000, focus, new Matrix4());
    const [u, v] = project(out, focus);
    expect([u, v].map((n) => +n.toFixed(3))).toEqual([0.5, 0.5]);
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      expect(inside(out, new Vector3(100 + x * SHADOW_CASTER_REACH, 50 + y * SHADOW_CASTER_REACH, 3))).toBe(true);
    }
  });
});

describe("the shadow light", () => {
  const pickFrom = (lights: GpuOdysseyLight[]) => {
    const pool = new GpuLightPool();
    pool.update(lights, new Vector3(0, 0, 0), 1);
    return pool.shadowLight;
  };

  it("is the best one marked for it, however bright or overhead the others are", () => {
    const unmarked = light(0, 0, 4), marked = light(8, 0, 3, { shadowFlag: 1 }), nearer = light(4, 0, 3, { shadowFlag: 1 });
    expect(unmarked.castsShadow).toBe(false);
    expect(pickFrom([unmarked, marked])).toBe(marked);
    expect(pickFrom([unmarked, marked, nearer])).toBe(nearer);
    expect(pickFrom([unmarked])).toBeNull();
  });

  it("passes over lamps that don't reach the focus, height aside", () => {
    const outOfReach = light(11, 0, 3, { shadowFlag: 1 });
    const sun = light(300, 0, 600, { shadowFlag: 1, radius: 2000, lightPriority: 5 });
    expect(pickFrom([outOfReach])).toBeNull();
    expect(pickFrom([outOfReach, sun])).toBe(sun);
    const high = light(9, 0, 50, { shadowFlag: 1 });
    expect(pickFrom([high])).toBe(high);
  });
});

describe("GpuShadowSelector", () => {
  it("fades in at three times a second, and the old light fully out before the next comes in", () => {
    const a = light(3, 0, 4, { shadowFlag: 1 }), b = light(0, 0, 4, { shadowFlag: 1 });
    const selector = new GpuShadowSelector();
    expect(selector.update(null, 1)).toBeNull();
    expect(selector.update(a, 0.1)?.fade).toBeCloseTo(0.3, 6);
    expect(selector.update(a, 1)?.fade).toBe(1);
    const half = selector.update(b, 1 / 6);
    expect(half?.light).toBe(a);
    expect(half?.fade).toBeCloseTo(0.5, 6);
    expect(selector.update(b, 0.2)).toBeNull();
    const next = selector.update(b, 0.1);
    expect(next?.light).toBe(b);
    expect(next?.fade).toBeCloseTo(0.3, 6);
  });

  it("lets the area's own sun cast, but not its ambient half", () => {
    expect(new AreaSunLight(false).castsShadow).toBe(true);
    expect(new AreaSunLight(true).castsShadow).toBe(false);
  });
});

describe("staging a shadow", () => {
  const focus = new Vector3(0, 0, 0);
  const stage = (l: GpuOdysseyLight, fade = 1) => {
    const maps = new ShadowMaps(fakeDevice().device);
    stageShadows(maps, { light: l, fade }, focus);
    return maps;
  };

  it("lays a lamp's darkness out around the lamp", () => {
    const maps = stage(light(3, 0, 6, { shadowFlag: 1 }), 0.5);
    expect(maps.read(0).slice(4, 5)).toEqual([0.5]);
    expect(maps.read(0).slice(8)).toEqual([3, 0, 0, 8]);
  });

  it("lays a big light's out 50 m around the focus", () => {
    expect(stage(light(300, 0, 600, { radius: 2000 })).read(0).slice(8)).toEqual([0, 0, 0, 50]);
  });

  it("draws nothing for a light too low over the focus, or none", () => {
    expect(stage(light(0, 0, 1.7)).count).toBe(0);
    expect(stage(light(0, 0, 1.8)).count).toBe(1);
    const maps = new ShadowMaps(fakeDevice().device);
    stageShadows(maps, null, focus);
    expect(maps.count).toBe(0);
  });

  it("lets objects cast within 35 m of the focus and inside the light's reach", () => {
    const sun = light(300, 0, 600, { radius: 2000 }), lamp = light(0, 0, 5);
    expect(castsShadowAt(new Vector3(34, 0, 0), focus, sun)).toBe(true);
    expect(castsShadowAt(new Vector3(36, 0, 0), focus, sun)).toBe(false);
    expect(castsShadowAt(new Vector3(34, 0, 0), focus, sun, SHADOW_CASTER_REACH_TSL)).toBe(false);
    expect(castsShadowAt(new Vector3(8, 0, 0), focus, lamp)).toBe(true);
    expect(castsShadowAt(new Vector3(9, 0, 0), focus, lamp)).toBe(false);
  });
});

describe("shadow casting parts", () => {
  const part = (extra: Record<string, unknown> = {}) => ({
    name: "p", nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh, flagShadow: true, flagRender: false,
    vertices: [0, 0, 0, 1, 0, 0, 0, 1, 1], indices: [0, 1, 2], ...extra,
  } as any);

  it("are the rigid ones marked for it, drawn or not", () => {
    expect(castsPartShadow(part())).toBe(true);
    expect(castsPartShadow(part({ flagRender: true }))).toBe(true);
    expect(castsPartShadow(part({ flagShadow: false }))).toBe(false);
    for (const type of [OdysseyModelNodeType.Skin, OdysseyModelNodeType.Saber, OdysseyModelNodeType.AABB]) {
      expect(castsPartShadow(part({ nodeType: OdysseyModelNodeType.Mesh | type }))).toBe(false);
    }
    expect(castsPartShadow(part({ nodeType: OdysseyModelNodeType.Light }))).toBe(false);
  });

  it("only cast on characters and placeables", () => {
    const of = (classification: number) => isShadowCastingModel({ modelHeader: { classification } } as any);
    expect([OdysseyModelClass.CREATURE, OdysseyModelClass.PLACEABLE].map(of)).toEqual([true, true]);
    expect([OdysseyModelClass.OTHER, OdysseyModelClass.EFFECT, OdysseyModelClass.DOOR, OdysseyModelClass.LIGHTSABER, OdysseyModelClass.FLYER].map(of)).toEqual([false, false, false, false, false]);
  });

  it("that are never drawn go into the shadow map alone", () => {
    const mesh = buildShadowMesh(part())!;
    expect([mesh.shadowOnly, mesh.castShadow, mesh.pickable, mesh.material.visible]).toEqual([true, true, false, false]);
    expect(mesh.shadowDrawCount).toBe(3);
  });
});
