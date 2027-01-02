/**
 * @jest-environment node
 *
 * Dynamic lighting on the WebGPU path: the frame light buffer, per-object
 * light indices, which MDL meshes are lit, MDL light nodes and the
 * selection of lights for dynamic objects.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Quaternion, Vector3 } from "@math";
import { LIGHT_FLOATS, LightBuffer, createShaderComposer, reflectBindings, reflectVertexInputs, type Mesh } from "@gpu";
import { BoundControllerKind } from "@engine/odyssey/BoundControllerKind";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelMDXFlag } from "@core/enums/odyssey/OdysseyModelMDXFlag";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { MDLLoader } from "@engine/loaders/MDLLoader";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { buildGpuModel, createOdysseyMaterial, isOdysseyMeshLit } from "@engine/render/gpu/GpuModelBuilder";
import { GpuOdysseyLight, GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { AreaSunLight, collectStaticModelLights, fadeObjectLights, selectObjectLights, stageLights, type ObjectLightFades } from "@engine/render/gpu/GpuSceneLights";
import { GpuLightPool } from "@engine/render/gpu/GpuLightPool";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import { odysseyQuadraticAttenuation } from "@engine/render/odysseyLighting";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";

const textures = {
  load: async (): Promise<null> => null,
  loadLightmap: async (): Promise<null> => null,
  animate: (): void => undefined,
  bindLightmap: (): void => undefined,
} as unknown as GpuTextureCache;

function fakeDevice() {
  const writes: { size: number }[] = [];
  const device = {
    createBuffer: (d: { size: number }) => ({ size: d.size, destroy: (): void => undefined }),
    queue: { writeBuffer: (_b: unknown, _o: number, _d: unknown, _do: number, size: number) => writes.push({ size }) },
  } as unknown as GPUDevice;
  return { device, writes };
}

function lightNode(name: string, extra: Record<string, unknown> = {}) {
  return {
    name, nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Light,
    position: new Vector3(), quaternion: new Quaternion(), controllers: new Map(), children: [],
    color: { r: 1, g: 0.5, b: 0.25 }, radius: 4, multiplier: 1,
    lightPriority: 3, ambientFlag: 0, dynamicFlag: 1, affectDynamicFlag: 1, fadingLightFlag: 0,
    ...extra,
  } as any;
}

function meshNode(extra: Record<string, unknown> = {}) {
  return {
    name: "m", nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh, flagRender: true,
    vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], tvectors: [[0, 0, 1, 0, 0, 1]],
    indices: [0, 1, 2], textureMap1: "", diffuse: { r: 1, g: 1, b: 1 }, controllers: new Map(),
    MDXDataBitmap: 0, flagShadow: false, backgroundGeometry: false,
    position: new Vector3(), quaternion: new Quaternion(), children: [],
    ...extra,
  } as any;
}

describe("LightBuffer", () => {
  it("stages lights in order and uploads only the used range", () => {
    const { device, writes } = fakeDevice();
    const lights = new LightBuffer(device, 1);
    lights.begin();
    expect(lights.push(1, 2, 3, 0.5, 1, 0.5, 0.25)).toBe(0);
    expect(lights.push(4, 5, 6, 0, 0, 0, 1, true)).toBe(1);
    expect(lights.read(0)).toEqual([1, 2, 3, 0.5, 1, 0.5, 0.25, 0]);
    expect(lights.read(1)).toEqual([4, 5, 6, 0, 0, 0, 1, 1]);
    const generation = lights.generation;
    for (let i = 0; i < 70; i++) lights.push(0, 0, 0, 0, 0, 0, 0);
    expect(lights.generation).toBeGreaterThan(generation);
    expect(lights.read(1)).toEqual([4, 5, 6, 0, 0, 0, 1, 1]);
    lights.upload();
    expect(writes.at(-1)!.size).toBe(72 * LIGHT_FLOATS * 4);
  });

  it("stores light lists of any length after the lights, once per array", () => {
    const { device, writes } = fakeDevice();
    const lights = new LightBuffer(device, 4);
    lights.begin();
    for (let i = 0; i < 3; i++) lights.push(i, 0, 0, 0, 1, 1, 1);
    lights.beginLists();
    expect(lights.pushList(null)).toEqual([0, 0]);
    expect(lights.pushList([])).toEqual([0, 0]);
    const nine = [0, 1, 2, 2, 1, 0, 0, 1, 2];
    // Lists start at the record after the last light (8 words per record).
    expect(lights.pushList(nine)).toEqual([24, 9]);
    expect(lights.pushList(nine)).toEqual([24, 9]);
    expect(lights.pushList([2, 1])).toEqual([33, 2]);
    expect(lights.pushList([0, 1, 2, 0], 3)).toEqual([35, 3]);
    expect(lights.readList(24, 9)).toEqual(nine);
    expect(lights.readList(33, 2)).toEqual([2, 1]);
    expect(lights.readList(35, 3)).toEqual([0, 1, 2]);
    // The buffer grew to hold the lists, keeping the lights.
    expect(lights.capacity).toBeGreaterThanOrEqual(6);
    expect(lights.read(2)).toEqual([2, 0, 0, 0, 1, 1, 1, 0]);
    lights.upload();
    expect(writes.at(-1)!.size).toBe((3 + 2) * LIGHT_FLOATS * 4);
    // A light pushed after the lists drops them, so they never overlap lights.
    lights.push(9, 9, 9, 0, 1, 1, 1);
    expect(lights.pushList([3])).toEqual([32, 1]);
  });
});

describe("odysseyStatic lighting", () => {
  it("reads normals and binds the light buffer only when lit", () => {
    const composer = createShaderComposer();
    const lit = composer.compose(odysseyStaticSource, { USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_LIGHTING: true });
    expect(reflectVertexInputs(lit).map((i) => i.name)).toEqual(["position", "normal", "uv"]);
    expect(reflectBindings(lit).find((b) => b.group === 0 && b.binding === 3)?.name).toBe("lights");
    const unlit = composer.compose(odysseyStaticSource, { USE_UV: true, USE_MAP: true });
    expect(reflectVertexInputs(unlit).map((i) => i.name)).toEqual(["position", "uv"]);
    expect(reflectBindings(unlit).some((b) => b.group === 0 && b.binding === 3)).toBe(false);
  });

  it("never lets lighting plus self-illumination go below black", () => {
    const composer = createShaderComposer();
    for (const defines of [
      { USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_LIGHTING: true },
      { USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_LIGHTMAP: true, USE_LIGHTMAP_LIGHTING: true },
      { USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_LIGHTMAP: true },
    ]) {
      const source = composer.compose(odysseyStaticSource, defines);
      const lighting = source.split(/\r?\n/).filter((line) => /^\s*rgb = rgb \*/.test(line));
      expect(lighting.length).toBeGreaterThan(0);
      for (const line of lighting) expect(line).toMatch(/rgb \* (max\(.*, vec3<f32>\(0\.0\)\)|clamp\(.*, vec3<f32>\(0\.0\), vec3<f32>\(1\.0\)\));$/);
    }
  });

  it("adds a tint to the light only when the object has one", () => {
    const composer = createShaderComposer();
    const defines = { USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_LIGHTING: true };
    const tint = /rgb \+ tintBase \* material\.params11\.rgb/;
    expect(composer.compose(odysseyStaticSource, { ...defines, USE_TINT: true })).toMatch(tint);
    expect(composer.compose(odysseyStaticSource, defines)).not.toMatch(tint);
  });

  it("saturates a runtime-baked placeable's light at white, as a vertex colour does", () => {
    const composer = createShaderComposer();
    const baked = composer.compose(odysseyStaticSource, { USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_LIGHTING: true, USE_LIGHTMAP: true, USE_LIGHTMAP_LIGHTING: true });
    const lighting = baked.split(/\r?\n/).filter((line) => /^\s*rgb = rgb \*/.test(line));
    expect(lighting).toHaveLength(1);
    // Baked light, the object's lights and self-illumination together never pass 1.
    expect(lighting[0]).toMatch(/clamp\(irradiance \+ object_light_irradiance\(.*\) \+ material\.params1\.rgb, vec3<f32>\(0\.0\), vec3<f32>\(1\.0\)\);$/);
  });
});

describe("lit MDL meshes", () => {
  it("follows tangents, the shadow flag, castShadow, static and background geometry", () => {
    expect(isOdysseyMeshLit(meshNode())).toBe(false);
    expect(isOdysseyMeshLit(meshNode({ MDXDataBitmap: OdysseyModelMDXFlag.TANGENT1 }))).toBe(true);
    expect(isOdysseyMeshLit(meshNode({ flagShadow: true }))).toBe(true);
    expect(isOdysseyMeshLit(meshNode(), { castShadow: true })).toBe(true);
    expect(isOdysseyMeshLit(meshNode({ flagShadow: true }), { static: true })).toBe(false);
    expect(isOdysseyMeshLit(meshNode({ flagShadow: true, backgroundGeometry: true }))).toBe(false);
    expect(isOdysseyMeshLit(meshNode({ backgroundGeometry: true }), { lighting: true, static: true })).toBe(true);
  });

  it("sets USE_LIGHTING and the authored self-illumination", () => {
    const controllers = new Map([[OdysseyModelControllerType.SelfIllumColor, { data: [{ x: 0.1, y: 0.2, z: 0.3 }] }]]);
    const material = createOdysseyMaterial(meshNode({ controllers }), textures, [], { castShadow: true });
    expect(material.defines.USE_LIGHTING).toBe(true);
    expect(Array.from(material.params.slice(3, 6)).map((v) => +v.toFixed(5))).toEqual([0.1, 0.2, 0.3]);
    expect(createOdysseyMaterial(meshNode(), textures, []).defines.USE_LIGHTING).toBeUndefined();
  });

  it("lights what stands in a room as an object, and the walls around it as a room", async () => {
    const wall = meshNode({ name: "wall" }), palm = meshNode({ name: "palm" });
    const rootNode = { ...meshNode({ name: "m41ad_03b", children: [wall, palm] }), nodeType: OdysseyModelNodeType.Header };
    const model = { rootNode, names: ["m41ad_03b"], animations: [] as unknown[], geometryHeader: { modelName: "m41ad_03b" }, modelHeader: { superModelName: "NULL" } } as unknown as OdysseyModel;
    const room = await buildGpuModel(model, { textures, static: true, roomLighting: true, roomObjects: new Set([palm]) });
    const meshes = new Map<string, Mesh>();
    room.traverse((node) => { if ((node as Mesh).isMesh) meshes.set(node.name, node as Mesh); });
    expect(meshes.get("wall")!.material.defines).toMatchObject({ USE_DYNAMIC_ONLY_LIGHTS: true });
    expect(meshes.get("wall")!.material.defines.USE_LIGHTING).toBeUndefined();
    expect(meshes.get("wall")!.static).toBe(true);
    expect(meshes.get("palm")!.material.defines).toMatchObject({ USE_LIGHTING: true });
    expect(meshes.get("palm")!.material.defines.USE_DYNAMIC_ONLY_LIGHTS).toBeUndefined();
    // Its lights change as they flicker and move, so it can't be recorded once.
    expect(meshes.get("palm")!.static).toBe(false);
  });

  it("lights the models a room's reference nodes hang as objects, not as its walls", async () => {
    const model = (name: string, children: unknown[]) => ({
      rootNode: { ...meshNode({ name, children: children as never }), nodeType: OdysseyModelNodeType.Header },
      names: [name], animations: [] as unknown[], geometryHeader: { modelName: name }, modelHeader: { superModelName: "NULL" },
    }) as unknown as OdysseyModel;
    const hook = { ...meshNode({ name: "palmref" }), nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Reference, modelName: "or_palm" };
    const load = jest.spyOn(MDLLoader.loader, "load").mockResolvedValue(model("or_palm", [meshNode({ name: "palm" })]));
    try {
      const room = await GpuOdysseyModel.create(model("m41aa_02b", [meshNode({ name: "wall" }), hook]), textures, { static: true, receiveShadow: true, roomLighting: true });
      expect(room.meshes.find((mesh) => mesh.name === "wall")!.material.defines).toMatchObject({ USE_DYNAMIC_ONLY_LIGHTS: true, USE_SHADOWS: true });
      expect(room.references).toHaveLength(1);
      const { defines } = room.references[0].meshes[0].material;
      expect(defines.USE_DYNAMIC_ONLY_LIGHTS).toBeUndefined();
      expect(defines.USE_SHADOWS).toBeUndefined();
    } finally {
      load.mockRestore();
    }
  });

  it("adds an object's light to the bake of a lightmapped part standing in a room", () => {
    const part = meshNode({ hasLightmap: true, textureMap2: "lm" });
    expect(createOdysseyMaterial(part, textures, [], { static: true, roomLighting: true, roomObjects: new Set([part]) }).defines.USE_OBJECT_LIGHTMAP).toBe(true);
    expect(createOdysseyMaterial(part, textures, [], { static: true, roomLighting: true }).defines.USE_OBJECT_LIGHTMAP).toBeUndefined();
    const defines = { USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_LIGHTING: true, USE_LIGHTMAP: true, USE_LIGHTMAP_CLAMP: true };
    const composer = createShaderComposer();
    expect(composer.compose(odysseyStaticSource, { ...defines, USE_OBJECT_LIGHTMAP: true })).toMatch(/objectLight \+= frame\.sunColor/);
    expect(composer.compose(odysseyStaticSource, defines)).not.toMatch(/objectLight/);
  });
});

describe("MDL lights", () => {
  it("reads flags and constant controllers from the light node", () => {
    const controllers = new Map<number, unknown>([
      [OdysseyModelControllerType.Color, { data: [{ x: 0, y: 1, z: 0 }] }],
      [OdysseyModelControllerType.Radius, { data: [{ value: 6 }] }],
    ]);
    const light = new GpuOdysseyLight({ getWorldPosition: (out) => out.set(1, 2, 3) }, lightNode("l", { controllers }));
    expect([light.color.r, light.color.g, light.color.b]).toEqual([0, 1, 0]);
    expect(light.radius).toBe(6);
    expect(light.priority).toBe(3);
    expect(light.isDynamic).toBe(true);
    expect(light.affectsDynamicObjects).toBe(true);
    expect(new GpuOdysseyLight({ getWorldPosition: (o) => o }, lightNode("s", { dynamicFlag: 0, affectDynamicFlag: 0 })).affectsDynamicObjects).toBe(false);
    expect(new GpuOdysseyLight({ getWorldPosition: (o) => o }, lightNode("r", { radius: 0 })).affectsDynamicObjects).toBe(false);
  });

  it("collects a model's lights and lets light controllers drive them", async () => {
    const light = lightNode("lamp", { position: new Vector3(0, 0, 2) });
    const root = { ...meshNode(), name: "root", nodeType: OdysseyModelNodeType.Header, position: new Vector3(1, 0, 0), children: [light] };
    const model = { rootNode: root, names: ["root", "lamp"], animations: [], geometryHeader: { modelName: "t" }, modelHeader: { superModelName: "NULL" } } as unknown as OdysseyModel;

    const rooms = collectStaticModelLights(model, new Vector3(10, 0, 0));
    expect(rooms).toHaveLength(1);
    expect(rooms[0].getWorldPosition(new Vector3()).toArray()).toEqual([11, 0, 2]);

    const gpu = await GpuOdysseyModel.create(model, textures);
    expect(gpu.lights).toHaveLength(1);
    const lamp = gpu.getObjectByName("lamp") as any;
    expect(lamp.light).toBe(gpu.lights[0]);
    expect(gpu.appliesControllerKind(BoundControllerKind.Light, lamp)).toBe(true);
    expect(gpu.appliesControllerKind(BoundControllerKind.Light, gpu.getObjectByName("root") as any)).toBe(false);
  });
});

describe("an object's lights", () => {
  const at = (x: number, extra: Record<string, unknown> = {}, y = 0, z = 0) => {
    const p = new Vector3(x, y, z);
    return new GpuOdysseyLight({ getWorldPosition: (out) => out.copy(p) }, lightNode(`l${x}`, extra));
  };
  const buffer = () => {
    const made = new LightBuffer(fakeDevice().device);
    made.begin();
    return made;
  };

  it("stages coloured lights that affect objects", () => {
    const lights = buffer();
    const staged = stageLights(lights, [at(20), at(5), at(-5, { dynamicFlag: 0, affectDynamicFlag: 0 }), at(1, { color: { r: 0, g: 0, b: 0 }, controllers: new Map() }), at(-3)]);
    expect(staged.map((s) => s.position.x)).toEqual([20, 5, -3]);
    expect(lights.read(1)).toEqual([5, 0, 0, odysseyQuadraticAttenuation(4), 1, 0.5, 0.25, 0]);
  });

  it("takes the best three whose radius covers the object, not the first three", () => {
    // Radius 4: the light at 5 is out of reach.
    const staged = stageLights(buffer(), [at(5), at(3.5), at(-3), at(2), at(1)]);
    expect(selectObjectLights(staged, new Vector3())).toEqual([4, 3, 2]);
    expect(selectObjectLights(staged, new Vector3(30, 0, 0))).toEqual([]);
    // Light Count above three: every light in reach, up to the limit.
    expect(selectObjectLights(staged, new Vector3(), [], 4)).toEqual([4, 3, 2, 1]);
    expect(selectObjectLights(staged, new Vector3(), [], Number.POSITIVE_INFINITY)).toEqual([4, 3, 2, 1]);
  });

  it("ranks priority over type over nearness, and leaves height out", () => {
    const near = at(1, { lightPriority: 5, dynamicFlag: 1 });
    const second = at(3, { lightPriority: 2, dynamicFlag: 2 }, 0, 50);
    const first = at(3, { lightPriority: 2, dynamicFlag: 1 });
    const staged = stageLights(buffer(), [near, second, first]);
    expect(selectObjectLights(staged, new Vector3()).map((i) => staged[i].light)).toEqual([first, second, near]);
  });

  it("eases fading lights in and out over a third of a second and switches the others", () => {
    const fading = at(1, { fadingLightFlag: 1 }), steady = at(2, { fadingLightFlag: 0 });
    const fades: ObjectLightFades = new Map();
    const frame = (x: number, delta: number) => {
      const lights = buffer();
      const staged = stageLights(lights, [fading, steady]);
      return fadeObjectLights(lights, staged, new Vector3(x, 0, 0), fades, delta).map((i) => lights.read(i)[4]);
    };
    expect(frame(0, 0.1)).toEqual([1]);
    expect(frame(0, 0.1).map((v) => +v.toFixed(2))).toEqual([0.3, 1]);
    expect(frame(0, 1)).toEqual([1, 1]);
    // Out of reach of both: the steady one goes at once.
    expect(frame(50, 0.1).map((v) => +v.toFixed(2))).toEqual([0.7]);
    expect(frame(50, 0.5)).toEqual([]);
    expect(fades.size).toBe(0);
  });

  it("holds a slot for a light that is still fading out", () => {
    const old = at(-3, { fadingLightFlag: 1 });
    const others = [at(4, { fadingLightFlag: 1 }), at(5, { fadingLightFlag: 1 }), at(6, { fadingLightFlag: 1 })];
    const fades: ObjectLightFades = new Map([[old, 1]]);
    const lights = buffer();
    const staged = stageLights(lights, [old, ...others]);
    fadeObjectLights(lights, staged, new Vector3(5, 0, 0), fades, 0.1);
    expect([...fades.keys()]).toHaveLength(3);
    expect(fades.get(old)).toBeCloseTo(0.7);
    fadeObjectLights(lights, staged, new Vector3(5, 0, 0), fades, 0.5);
    expect(fades.size).toBe(3);
    expect(others.every((light) => fades.has(light))).toBe(true);
  });
});

describe("room lights", () => {
  it("keeps a light the room animates as its running copy", () => {
    const node = (name: string) => ({ ...lightNode(name), position: { x: 1, y: 2, z: 3 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, children: [] });
    const model = { rootNode: { name: "root", nodeType: 1, position: { x: 0, y: 0, z: 0 }, quaternion: { x: 0, y: 0, z: 0, w: 1 }, children: [node("Blink"), node("lamp")] } };
    const running = new GpuOdysseyLight({ getWorldPosition: (out) => out.set(9, 9, 9) }, lightNode("blink"));
    const lights = collectStaticModelLights(model as never, new Vector3(10, 0, 0), (name) => name === "blink" ? running : undefined);
    expect(lights[0]).toBe(running);
    expect(lights[1].getWorldPosition(new Vector3()).toArray()).toEqual([11, 2, 3]);
  });

  it("puts the sun first among them only while it has a colour", () => {
    const sun = new AreaSunLight(false);
    expect(sun.lit).toBe(false);
    sun.color.setRGB(0.1, 0.1, 0.1);
    expect(sun.lit).toBe(true);
    const lamp = { color: { r: 1, g: 1, b: 1 }, radius: 5, priority: 2, isAmbient: false, dynamicType: 1, isFading: false, getWorldPosition: (out: Vector3) => out.set(0, 0, 0) };
    const pool = new GpuLightPool();
    pool.update([lamp, sun], { x: 0, y: 0, z: 0 }, 0.1);
    expect(pool.bound).toEqual([sun, lamp]);
    expect(pool.bump.map((l) => l.light)).toEqual([sun]);
    expect(pool.lightmap.map((l) => l.light)).toEqual([sun, lamp]);
  });
});
