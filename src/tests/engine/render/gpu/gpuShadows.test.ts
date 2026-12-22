/**
 * @jest-environment node
 *
 * Dynamic shadows on the WebGPU path: the shadow map array and its uniform
 * packing, the caster / receiver shaders, shadow camera fitting and the
 * selection of shadow-casting lights around the party leader.
 */
import { describe, expect, it } from "@jest/globals";
import { Matrix4, Quaternion, Vector3, Vector4 } from "@math";
import { MAX_SHADOW_MAPS, ShadowMaps, createShaderComposer, reflectBindings, reflectVertexInputs, shaderSources } from "@gpu";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { GpuOdysseyLight } from "@engine/render/gpu/GpuOdysseyModel";
import { GpuShadowSelector, fitShadowCamera, shadowStrength, stageShadows } from "@engine/render/gpu/GpuShadowLights";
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

describe("ShadowMaps", () => {
  it("stages up to MAX_SHADOW_MAPS lights and clamps strength", () => {
    const { device, writes } = fakeDevice();
    const maps = new ShadowMaps(device, 1024);
    maps.begin();
    const m = new Matrix4().makeTranslation(1, 2, 3);
    expect(maps.add({ viewProjection: m, position: new Vector3(4, 5, 6), influence: 7, strength: 2, distant: 0.5 })).toBe(0);
    expect(Array.from(maps.viewProjection(0))).toEqual(m.elements);
    expect(maps.read(0)).toEqual([4, 5, 6, 7, 1, 0.5, 0, 0]);
    for (let i = 1; i < MAX_SHADOW_MAPS; i++) maps.add({ viewProjection: m, position: new Vector3(), influence: 1, strength: 1 });
    expect(maps.add({ viewProjection: m, position: new Vector3(), influence: 1, strength: 1 })).toBe(-1);
    maps.upload();
    expect(writes.at(-1)).toBe((16 + MAX_SHADOW_MAPS * 24) * 4);
    const generation = maps.generation;
    maps.resize(2048);
    expect(maps.generation).toBe(generation + 1);
  });

  it("packs the tuning parameters into the header", () => {
    const { device, data } = fakeDevice();
    const maps = new ShadowMaps(device, 1024);
    maps.begin();
    Object.assign(maps, {
      radialFadeStart: 0.5, edgeFade: 0.25, constantBias: 0.002, slopeBias: 0.004,
      floorBiasScale: 0.3, contactNormalZ: 0.6, texelSpreadLocal: 2, texelSpreadDistant: 1, minDarkness: 0.1,
      soft: true,
    });
    maps.upload();
    const header = Array.from(data.at(-1)!.subarray(0, 16));
    const expected = [0, 1 / 1024, 0.5, 0.25, 0.002, 0.004, 0.3, 0.6, 2, 1, 0.1, 1, 0, 0, 0, 0];
    header.forEach((v, i) => expect(v).toBeCloseTo(expected[i], 6));
  });
});

describe("shadow shaders", () => {
  it("the caster pass reads positions, objects and the shadow data only", () => {
    const source = createShaderComposer().compose(shaderSources.shadow);
    expect(reflectVertexInputs(source).map((i) => i.name)).toEqual(["position"]);
    const groups = reflectBindings(source).map((b) => `${b.group}:${b.binding}:${b.name}`);
    expect(groups).toEqual(expect.arrayContaining(["0:1:objects", "0:4:shadowData", "1:0:shadowPass"]));
  });

  it("test every tap at the receiver's depth, so casters near it still shadow fully", () => {
    const source = createShaderComposer().compose(odysseyStaticSource, { USE_NORMAL: true, USE_LIGHTMAP: true, USE_UV: true, USE_SHADOWS: true });
    const start = source.indexOf("fn shadow_light_factor(");
    const body = source.slice(start, source.indexOf("\nfn ", start + 1));
    const taps = body.match(/textureSampleCompareLevel\([^;]*;/g) ?? [];
    expect(taps).toHaveLength(1);
    expect(taps[0]).toContain("i, compare)");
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
  it("aims a local light's map at the focus with the focus inside the depth range", () => {
    const focus = new Vector3(10, 5, 0);
    const out = new Matrix4();
    const fitted = fitShadowCamera(new Vector3(12, 5, 6), 10, focus, out);
    expect(fitted.distant).toBe(false);
    const [u, v, z] = project(out, focus);
    expect(u).toBeCloseTo(0.5, 5);
    expect(v).toBeCloseTo(0.5, 5);
    expect(z).toBeGreaterThan(0);
    expect(z).toBeLessThan(1);
    // A point between the light and the focus is nearer the light.
    expect(project(out, new Vector3(11, 5, 3))[2]).toBeLessThan(z);
  });

  it("raises a light level with the focus above it", () => {
    const focus = new Vector3();
    const out = new Matrix4();
    fitShadowCamera(new Vector3(3, 0, 0.1), 2, focus, out);
    const [u, v] = project(out, focus);
    expect(u).toBeCloseTo(0.5, 5);
    expect(v).toBeCloseTo(0.5, 5);
  });

  it("boxes a distant light's map ±16 m around the focus", () => {
    const focus = new Vector3(0, 0, 0);
    const out = new Matrix4();
    const fitted = fitShadowCamera(new Vector3(0, 0, 500), 1000, focus, out);
    expect(fitted.distant).toBe(true);
    const [u, v, z] = project(out, focus);
    expect([u, v].map((n) => +n.toFixed(5))).toEqual([0.5, 0.5]);
    expect(z).toBeCloseTo(0.5, 5);
    const [edgeU] = project(out, new Vector3(16, 0, 0));
    const [edgeV] = project(out, new Vector3(0, 16, 0));
    expect(Math.min(Math.abs(edgeU - 0.5), Math.abs(edgeV - 0.5))).toBeCloseTo(0, 5);
    expect(Math.max(Math.abs(edgeU - 0.5), Math.abs(edgeV - 0.5))).toBeCloseTo(0.5, 5);
  });

  it("scales strength by opacity, fade and distance", () => {
    expect(shadowStrength(0, 1, 10)).toBe(0);
    expect(shadowStrength(1, 1, 10)).toBeCloseTo(0.25, 6);
    expect(shadowStrength(1, 1, 1000)).toBeCloseTo(0.675, 6);
    expect(shadowStrength(1, 0.5, 10)).toBeCloseTo(0.125, 6);
    expect(shadowStrength(4, 1, 1000)).toBe(1);
  });
});

describe("GpuShadowSelector", () => {
  const focus = new Vector3(0, 0, 0);

  it("picks visible, non-ambient lights overhead and in reach, most overhead first", () => {
    const selector = new GpuShadowSelector();
    selector.maxLights = 1;
    const slanted = light(5, 0, 3);
    const overhead = light(0.5, 0, 4);
    const lights = [
      slanted, overhead,
      light(0, 0, 1),                                  // not far enough above
      light(30, 0, 5),                                 // out of reach
      light(0, 0, 5, { ambientFlag: 1 }),              // ambient
      light(0, 0, 5, { color: { r: 0.05, g: 0.05, b: 0.05 } }), // too dim
    ];
    const first = selector.update(lights, focus, 0.15);
    expect(first.map((s) => s.light)).toEqual([overhead]);
    expect(first[0].fade).toBeCloseTo(0.5, 6);
    expect(selector.update(lights, focus, 0.3)[0].fade).toBe(1);
  });

  it("keeps the current light against a slightly better one and fades the old one out", () => {
    const selector = new GpuShadowSelector();
    selector.maxLights = 1;
    const a = light(3, 0, 4);
    selector.update([a], focus, 1);
    const slightlyBetter = light(2.8, 0, 4);
    expect(selector.update([a, slightlyBetter], focus, 0.1).map((s) => s.light)).toEqual([a]);
    const muchBetter = light(0, 0, 4);
    const switching = selector.update([a, muchBetter], focus, 0.1);
    const fadeOf = (target: GpuOdysseyLight) => switching.find((s) => s.light === target)?.fade;
    expect(switching).toHaveLength(2);
    expect(fadeOf(a)).toBeCloseTo(1 - 2 * (0.1 / 0.3), 6);
    expect(fadeOf(muchBetter)).toBeCloseTo(0.1 / 0.3, 6);
    const settled = selector.update([a, muchBetter], focus, 0.2);
    expect(settled).toHaveLength(1);
    expect(settled[0].light).toBe(muchBetter);
  });

  it("stages nothing when the area has no shadow opacity", () => {
    const { device } = fakeDevice();
    const maps = new ShadowMaps(device);
    const selector = new GpuShadowSelector();
    const selected = selector.update([light(0, 0, 4)], focus, 1);
    stageShadows(maps, selected, focus, 0);
    expect(maps.count).toBe(0);
    stageShadows(maps, selected, focus, 1);
    expect(maps.count).toBe(1);
    expect(maps.read(0).slice(0, 4)).toEqual([0, 0, 4, 10]);
  });
});
