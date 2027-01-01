/**
 * @jest-environment node
 *
 * Odyssey material features on the WebGPU path: environment cube maps
 * (TXI envmaptexture / "DEFAULT") and MDL animated UVs.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Quaternion, Vector3 } from "@math";
import { Geometry, Material, Mesh, Skin, createShaderComposer, reflectBindings } from "@gpu";
import { TXI } from "@core/resource/TXI";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { applyBumpMap, applyOdysseyTextures, applyWater, buildForceShieldMesh, createOdysseyMaterial, resolveEnvMapName, resolveObjectEnvMap } from "@engine/render/gpu/GpuModelBuilder";
import { BLENDED_ALPHA, GpuTextureCache, PUNCHTHROUGH_ALPHA, UV_OFFSET_PERIOD, resolveAlpha } from "@engine/render/gpu/GpuTextureCache";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";

function fakeDevice(): GPUDevice {
  return {
    createShaderModule: jest.fn(() => ({})),
    createBindGroupLayout: jest.fn(() => ({})),
    createSampler: jest.fn(() => ({})),
  } as unknown as GPUDevice;
}

function entry(name: string, dimension: "2d" | "cube", txi = new TXI(""), kind: "tga" | "tpc" = "tpc") {
  const uploaded = { texture: { name } as never, dimension, compressed: false, hasAlpha: true };
  return { name, uploaded, frames: [uploaded], fps: 1, txi, kind, alpha: { transparent: false, alphaTest: 0, ignoreAlpha: true, additive: false, decal: false } };
}

describe("environment maps", () => {
  it("resolves DEFAULT to the area's map and skips empty names", () => {
    expect(resolveEnvMapName("CM_Baremetal", "")).toBe("cm_baremetal");
    expect(resolveEnvMapName("default", "CM_Endar")).toBe("cm_endar");
    expect(resolveEnvMapName("DEFAULT", "")).toBe("");
    expect(resolveEnvMapName(null, "CM_Endar")).toBe("");
    expect(resolveEnvMapName("null", "")).toBe("");
  });

  it("binds the TXI cube map, its alpha and lights the material", async () => {
    const txi = new TXI("");
    txi.envMapTexture = "DEFAULT";
    txi.envMapAlpha = 0.5;
    const loaded: string[] = [];
    const textures = {
      defaultEnvMap: "CM_Test",
      load: async (name: string) => { loaded.push(name); return name === "cm_test" ? entry(name, "cube") : entry(name, "2d", txi); },
      animate: (): void => undefined,
    } as unknown as GpuTextureCache;
    const material = new Material();
    await applyOdysseyTextures(material, "metal", "", textures);
    expect(loaded).toEqual(["metal", "cm_test"]);
    expect(material.textures.get("envMap")?.dimension).toBe("cube");
    expect(material.defines.USE_ENVMAP).toBe(true);
    expect(material.defines.USE_LIGHTING).toBe(true);
    expect(material.params[6]).toBe(0.5);
  });

  it("stops a texture at the edges its settings clamp and repeats it past the others", async () => {
    const modes = async (settings: string) => {
      const textures = { defaultEnvMap: "", load: async (name: string) => entry(name, "2d", new TXI(settings)), animate: (): void => undefined } as unknown as GpuTextureCache;
      const material = new Material();
      await applyOdysseyTextures(material, "head", "", textures);
      const sampler = material.textures.get("map")?.sampler;
      return sampler && [sampler.addressModeU, sampler.addressModeV];
    };
    expect(await modes("clamp 3")).toEqual(["clamp-to-edge", "clamp-to-edge"]);
    expect(await modes("clamp 1")).toEqual(["clamp-to-edge", "repeat"]);
    expect(await modes("clamp 2")).toEqual(["repeat", "clamp-to-edge"]);
    // The renderer's own sampler repeats.
    expect(await modes("")).toBeUndefined();
  });

  it("wraps a flat texture named as an envmap round the view", async () => {
    const txi = new TXI("");
    txi.envMapTexture = "flat";
    const textures = {
      defaultEnvMap: "",
      load: async (name: string) => entry(name, "2d", txi),
      animate: (): void => undefined,
    } as unknown as GpuTextureCache;
    const material = new Material();
    await applyOdysseyTextures(material, "metal", "", textures);
    expect(material.defines.USE_ENVMAP).toBe(true);
    expect(material.defines.USE_ENVMAP_SPHERE).toBe(true);
    expect(material.textures.get("envMap")?.dimension).toBe("2d");
    const code = createShaderComposer().compose(odysseyStaticSource, { USE_MAP: true, USE_NORMAL: true, USE_ENVMAP: true, USE_ENVMAP_SPHERE: true, MAP_BINDING: 2, ENVMAP_BINDING: 0 });
    expect(code).toContain("var envTexture: texture_2d<f32>");
    expect(code).not.toContain("texture_cube<f32>;\n@group(2) @binding(1)");
    expect(code).toContain("sphere_map(reflect(viewRay, n))");
  });

  it("orders the cube map before the lightmap and diffuse map in group 2", () => {
    const composer = createShaderComposer();
    const group2 = (defines: Record<string, boolean | number>) => reflectBindings(composer.compose(odysseyStaticSource, defines))
      .filter((b) => b.group === 2).map((b) => [b.binding, b.name]);
    const sorted = (rows: (string | number)[][]) => rows.sort((a, b) => (a[0] as number) - (b[0] as number));
    expect(sorted(group2({ USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_ENVMAP: true, ENVMAP_BINDING: 0, MAP_BINDING: 2 }))).toEqual([
      [0, "envTexture"], [1, "envSampler"], [2, "mapTexture"], [3, "mapSampler"],
    ]);
    expect(sorted(group2({ USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_ENVMAP: true, USE_LIGHTMAP: true, ENVMAP_BINDING: 0, LIGHTMAP_BINDING: 2, MAP_BINDING: 4 }))).toEqual([
      [0, "envTexture"], [1, "envSampler"], [2, "lightmapTexture"], [3, "lightmapSampler"], [4, "mapTexture"], [5, "mapSampler"],
    ]);
  });
});

describe("animated UVs", () => {
  it("advances the offset and jitter steps once per frame into params2", () => {
    const cache = new GpuTextureCache(fakeDevice(), true);
    const material = new Material();
    cache.animateUV(material, 0.25, -0.5, 0.1, 0.2);
    expect(material.params[9]).toBeCloseTo(0.1, 6);
    cache.updateAnimations(0.016);
    cache.updateAnimations(0.016);
    // Speed 0.2 walks as far as 0.04 full steps a frame.
    expect(Array.from(material.params.slice(7, 11)).map((v) => +v.toFixed(5))).toEqual([0.5, -1, 0.1, 0.08]);
    // A paused frame (no world time) holds the scroll.
    cache.updateAnimations(0);
    expect(+material.params[7].toFixed(5)).toBe(0.5);
    cache.updateAnimations(0.016);
    expect(+material.params[7].toFixed(5)).toBe(0.75);
    cache.stopUVAnimation(material);
    cache.updateAnimations(0.016);
    expect(+material.params[7].toFixed(5)).toBe(0.75);
  });

  it("takes one full jitter step a frame at speed 1, and none at speed 0", () => {
    const cache = new GpuTextureCache(fakeDevice(), true);
    const thruster = new Material();
    cache.animateUV(thruster, 0, 0, 0.18, 1);
    for (let i = 0; i < 3; i++) cache.updateAnimations(0.016);
    expect(+thruster.params[10].toFixed(5)).toBe(3);
    // The game never moves a vertex whose jitter speed is 0.
    const still = new Material();
    cache.animateUV(still, 0.01, 0, 0.18, 0);
    cache.updateAnimations(0.016);
    expect(still.params[9]).toBe(0);
    expect(+still.params[7].toFixed(5)).toBe(0.01);
  });

  it("stops a released material's scroll, beaming fade and cycle texture", () => {
    const cache = new GpuTextureCache(fakeDevice(), true);
    const kept = new Material();
    const released = new Material();
    cache.animateUV(kept, 0.25, 0, 0, 0);
    cache.animateUV(released, 0.25, 0, 0, 0);
    cache.addBeaming(released);
    const cycle = { frames: [{ texture: {} }, { texture: {} }], fps: 1000 } as any;
    released.setTexture("map", { texture: cycle.frames[0].texture, dimension: "2d" } as any);
    cache.animate(released, cycle);
    cache.release(released);
    cache.updateAnimations(0.016);
    cache.setBeamingAlpha(0.5);
    expect(+kept.params[7].toFixed(5)).toBe(0.25);
    expect(released.params[7]).toBe(0);
    expect(released.opacity).not.toBe(0.5);
    expect(released.textures.get("map")?.texture).toBe(cycle.frames[0].texture);
  });

  it("wraps the offset where every enhanced water layer repeats", () => {
    const cache = new GpuTextureCache(fakeDevice(), true);
    const material = new Material();
    cache.animateUV(material, 0.5, 0.25, 0, 0);
    for (let i = 0; i < 3; i++) cache.updateAnimations(0.016);
    // Past one tile the offset keeps growing, so the half-size layer does not jump.
    expect(+material.params[7].toFixed(5)).toBe(1.5);
    for (let i = 0; i < 97; i++) cache.updateAnimations(0.016);
    expect(+material.params[7].toFixed(5)).toBe(0);
    expect(+material.params[8].toFixed(5)).toBe(25);
    // The wrap is a whole tile for the bump layers: half size, and the rotated 0.8 layer.
    const wrap = UV_OFFSET_PERIOD;
    for (const scaled of [wrap * 0.5, wrap * 0.8 * 0.6, wrap * 0.8 * 0.8]) {
      expect(Math.abs(scaled - Math.round(scaled))).toBeLessThan(1e-9);
    }
  });

  it("marks MDL animated-UV meshes and registers them", () => {
    const animateUV = jest.fn();
    const textures = { load: async (): Promise<null> => null, animate: (): void => undefined, animateUV } as unknown as GpuTextureCache;
    const node = {
      name: "water", nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh, flagRender: true,
      vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], textureMap1: "", diffuse: { r: 1, g: 1, b: 1 },
      controllers: new Map(), position: new Vector3(), quaternion: new Quaternion(), children: [],
      nAnimateUV: true, fUVDirectionX: 0.01, fUVDirectionY: 0, fUVJitter: 0, fUVJitterSpeed: 0,
    } as any;
    const material = createOdysseyMaterial(node, textures, []);
    expect(material.defines.USE_ANIMATED_UV).toBe(true);
    expect(animateUV).toHaveBeenCalledWith(material, 0.01, 0, 0, 0);
    expect(createOdysseyMaterial({ ...node, nAnimateUV: false }, textures, []).defines.USE_ANIMATED_UV).toBeUndefined();
  });
});

describe("additive textures", () => {
  it("draws a texture-additive mesh in the blended pass without depth writes", async () => {
    const additive = entry("plc_frcdist02", "2d");
    additive.alpha = { ...additive.alpha, additive: true };
    const textures = { load: async () => additive, animate: (): void => undefined } as unknown as GpuTextureCache;
    const material = new Material();
    await applyOdysseyTextures(material, "plc_frcdist02", "", textures);
    expect(material.blending).toBe("additive");
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
  });
});

describe("texture alpha", () => {
  const alphaOf = (txi: string, headerAlphaTest: number | undefined, hasAlpha = true) => resolveAlpha({ txi: new TXI(txi), headerAlphaTest, hasAlpha });

  it.each([0.15, 0.53, 0.99, 1, undefined])("cuts punchthrough textures out at 0.35 whatever their average alpha (%s)", (average) => {
    expect(PUNCHTHROUGH_ALPHA).toBe(0.35);
    expect(alphaOf("blending punchthrough", average)).toMatchObject({ transparent: false, alphaTest: 0.35, ignoreAlpha: false });
  });

  it("blends textures with see-through texels and leaves out only the clear ones", () => {
    expect(alphaOf("", 0.8)).toMatchObject({ transparent: true, alphaTest: BLENDED_ALPHA });
    expect(BLENDED_ALPHA).toBeLessThan(1 / 255);
    expect(alphaOf("", 1)).toMatchObject({ transparent: false, alphaTest: 0 });
    expect(alphaOf("", 0.8, false)).toMatchObject({ transparent: false, alphaTest: 0, ignoreAlpha: true });
  });

  it("keeps an envmap mask solid", () => {
    expect(alphaOf("envmaptexture CM_Baremetal", 0.6)).toMatchObject({ transparent: false, alphaTest: 0, ignoreAlpha: true });
  });

  it("lets blended textures hide what is behind them, decals too, but not glows", async () => {
    const draw = async (txi: string) => {
      const found = entry("cloak", "2d");
      found.alpha = alphaOf(txi, 0.8);
      const material = new Material();
      await applyOdysseyTextures(material, "cloak", "", { load: async () => found, animate: (): void => undefined } as unknown as GpuTextureCache);
      return [material.transparent, material.depthWrite];
    };
    expect(await draw("")).toEqual([true, true]);
    expect(await draw("decal 1")).toEqual([true, true]);
    expect(await draw("blending additive")).toEqual([true, false]);
  });

  it("shows decals from one side only, glowing or not", async () => {
    for (const txi of ["decal 1", "blending additive\ndecal 1"]) {
      const found = entry("fx_static", "2d");
      found.alpha = alphaOf(txi, 1);
      const material = new Material();
      await applyOdysseyTextures(material, "fx_static", "", { load: async () => found, animate: (): void => undefined } as unknown as GpuTextureCache);
      expect(found.alpha.decal).toBe(true);
      expect(material.side).toBe("front");
    }
  });
});

describe("bump and normal maps", () => {
  const bumpTxi = (name: string, scaling?: number) => {
    const txi = new TXI("");
    txi.bumpMapTexture = name;
    if (scaling !== undefined) txi.bumpMapScaling = scaling;
    return txi;
  };

  it("treats a TPC bump texture as a normal map and a TGA as a height map scaled by its own TXI", async () => {
    const animate = jest.fn();
    const tpc = { load: async (name: string) => entry(name, "2d", new TXI(""), "tpc"), animate } as unknown as GpuTextureCache;
    const normal = new Material();
    await applyBumpMap(normal, bumpTxi("Metal_N"), tpc);
    expect(normal.defines.USE_NORMALMAP).toBe(true);
    expect(normal.defines.USE_BUMPMAP).toBeUndefined();
    expect(normal.textures.get("bumpMap")?.dimension).toBe("2d");
    expect(animate).toHaveBeenCalledWith(normal, expect.anything(), "bumpMap");

    const tga = { load: async (name: string) => entry(name, "2d", bumpTxi("", 0.3), "tga"), animate } as unknown as GpuTextureCache;
    const height = new Material();
    await applyBumpMap(height, bumpTxi("Water_B"), tga);
    expect(height.defines.USE_BUMPMAP).toBe(true);
    expect(height.params[11]).toBeCloseTo(0.3, 6);
  });

  it("skips missing or null bump textures", async () => {
    const load = jest.fn(async (): Promise<null> => null);
    const material = new Material();
    await applyBumpMap(material, bumpTxi("null"), { load } as unknown as GpuTextureCache);
    await applyBumpMap(material, bumpTxi("gone"), { load } as unknown as GpuTextureCache);
    expect(load).toHaveBeenCalledTimes(1);
    expect(material.textures.has("bumpMap")).toBe(false);
  });

  it("binds the bump texture at the slot binding the renderer passes", () => {
    const composer = createShaderComposer();
    for (const define of ["USE_NORMALMAP", "USE_BUMPMAP"]) {
      const bindings = reflectBindings(composer.compose(odysseyStaticSource, {
        USE_NORMAL: true, USE_UV: true, USE_MAP: true, [define]: true, BUMPMAP_BINDING: 0, MAP_BINDING: 2,
      })).filter((b) => b.group === 2).map((b) => `${b.binding}:${b.name}`).sort();
      expect(bindings).toEqual(["0:bumpTexture", "1:bumpSampler", "2:mapTexture", "3:mapSampler"]);
    }
  });
});

describe("water and beaming", () => {
  const bumpTxi = (name: string, scaling?: number) => {
    const txi = new TXI("");
    txi.bumpMapTexture = name;
    if (scaling !== undefined) txi.bumpMapScaling = scaling;
    return txi;
  };
  const bumpEntry = (kind: "tga" | "tpc", scaling = 2) => {
    const txi = new TXI("");
    txi.bumpMapScaling = scaling;
    return entry("water_b", "2d", txi, kind) as any;
  };

  it("turns a height-bumped surface into premultiplied water blended over the scene", () => {
    const material = new Material();
    material.setTexture("bumpMap", { texture: {} as never, dimension: "2d" });
    material.defines.USE_BUMPMAP = true;
    applyWater(material, bumpEntry("tga"), 0.6);
    expect(material.defines.USE_WATER).toBe(true);
    expect(material.params[11]).toBeCloseTo(0.2, 6);
    expect(material.params[12]).toBeCloseTo(0.6, 6);
    // Blended over the scene, not added: Manaan's ocean (wateralpha 1) hides the skybox under it.
    expect(material.blending).toBe("premultiplied");
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(true);
    expect(material.textures.get("bumpMap")?.sampler?.lodMaxClamp).toBe(0);
  });

  it("keeps a normal map on water, and tells Enhanced Water when its alpha holds the heights", () => {
    const finished = new Material();
    finished.defines.USE_NORMALMAP = true;
    applyWater(finished, bumpEntry("tpc"), 0.5);
    expect(finished.defines.USE_NORMALMAP).toBe(true);
    expect(finished.defines.USE_BUMPMAP).toBeUndefined();
    expect(finished.defines.WATER_HEIGHT).toBeUndefined();

    const converted = new Material();
    converted.defines.USE_NORMALMAP = true;
    applyWater(converted, { ...bumpEntry("tga"), normalMap: true }, 1);
    expect(converted.defines).toMatchObject({ USE_NORMALMAP: true, WATER_HEIGHT: true, BUMP_HEIGHT: true, USE_PLAIN_WATER: true });
    expect(converted.defines.USE_BUMPMAP).toBeUndefined();
  });

  it("reads a height map that was converted as it loaded as a normal map", async () => {
    const textures = { load: async (name: string) => ({ ...entry(name, "2d", bumpTxi("", 0.3), "tga"), normalMap: true }), animate: jest.fn() } as unknown as GpuTextureCache;
    const material = new Material();
    await applyBumpMap(material, bumpTxi("Water_B"), textures);
    expect(material.defines.USE_NORMALMAP).toBe(true);
    expect(material.defines.USE_BUMPMAP).toBeUndefined();
  });

  it("draws faint water as its reflection alone and solid water as its texture plus the reflection", () => {
    const source = createShaderComposer().compose(odysseyStaticSource, {
      USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_ENVMAP: true, USE_NORMALMAP: true, USE_WATER: true, USE_PLAIN_WATER: true, USE_LIGHTING: true,
      BUMPMAP_BINDING: 0, ENVMAP_BINDING: 2, MAP_BINDING: 4,
    });
    expect(source).toContain("rgb = select(rgb + env * (1.0 - textureAlpha), env, material.params3.y < 1.0);");
    expect(source).toContain("color.a = material.params3.y * material.color.a;");
    // The fog lies over the finished water at full strength.
    expect(source).toContain("rgb = mix(rgb * color.a, frame.fogColor.rgb, waterFog);");
    expect(source).toContain("color.a = mix(color.a, 1.0, waterFog);");
  });

  it("fades beaming meshes with the area's beaming alpha", () => {
    const cache = new GpuTextureCache(fakeDevice(), true);
    const node = {
      name: "beam", nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh, flagRender: true,
      vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], textureMap1: "", diffuse: { r: 1, g: 1, b: 1 },
      controllers: new Map(), position: new Vector3(), quaternion: new Quaternion(), children: [], beaming: true,
    } as any;
    const material = createOdysseyMaterial(node, cache, []);
    expect(material.blending).toBe("additive");
    expect(material.transparent).toBe(true);
    cache.setBeamingAlpha(0.05);
    expect(material.opacity).toBeCloseTo(0.05, 6);
    cache.setBeamingAlpha(0);
    expect(material.opacity).toBe(0);
  });
});

describe("holograms and object envmaps", () => {
  const meshNode = (extra: Record<string, unknown> = {}) => ({
    name: "body", nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh, flagRender: true,
    vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], textureMap1: "", diffuse: { r: 1, g: 1, b: 1 },
    controllers: new Map(), position: new Vector3(), quaternion: new Quaternion(), children: [], ...extra,
  }) as any;
  const noTextures = { load: async (): Promise<null> => null, animate: (): void => undefined } as unknown as GpuTextureCache;

  it("a tint is added to the light and leaves the texture's colour alone", () => {
    const node = meshNode({ textureMap1: "plc_crate", diffuse: { r: 0.25, g: 0.5, b: 0.75 } });
    const plain = createOdysseyMaterial(node, noTextures, []);
    expect([plain.color.r, plain.color.g, plain.color.b]).toEqual([1, 1, 1]);
    expect(plain.defines.USE_TINT).toBeUndefined();
    const tinted = createOdysseyMaterial(node, noTextures, [], { tint: [-0.5, 0, 0.25] });
    expect([tinted.color.r, tinted.color.g, tinted.color.b]).toEqual([1, 1, 1]);
    expect(tinted.defines.USE_TINT).toBe(true);
    expect(Array.from(tinted.params.slice(43, 46))).toEqual([-0.5, 0, 0.25]);
  });

  it("leaves Bao-Dur's mechanical arm its own texture under an outfit in TSL", () => {
    const asked: string[] = [];
    const textures = { load: async (name: string): Promise<null> => { asked.push(name); return null; }, animate: (): void => undefined } as unknown as GpuTextureCache;
    const before = ApplicationProfile.GameKey;
    try {
      for (const [game, arm] of [[GameEngineType.TSL, "p_baodur_arm"], [GameEngineType.KOTOR, "outfit01"]] as const) {
        ApplicationProfile.GameKey = game;
        asked.length = 0;
        createOdysseyMaterial(meshNode({ textureMap1: "P_BaoDur_Arm" }), textures, [], { textureVar: "outfit01" });
        createOdysseyMaterial(meshNode({ textureMap1: "P_BaoDur_BC01" }), textures, [], { textureVar: "outfit01" });
        expect(asked).toEqual([arm, "outfit01"]);
      }
    } finally {
      ApplicationProfile.GameKey = before;
    }
  });

  it("keeps transparency-hinted meshes (head skins, eyes, hair) opaque and depth-writing", async () => {
    const pending: Promise<void>[] = [];
    const face = createOdysseyMaterial(meshNode({ name: "head_geo", transparencyHint: true }), noTextures, pending);
    await Promise.all(pending);
    expect(face.transparent).toBe(false);
    expect(face.depthWrite).toBe(true);
    // An alpha controller below one still blends.
    const faded = createOdysseyMaterial(meshNode({
      transparencyHint: true,
      controllers: new Map([[OdysseyModelControllerType.Alpha, { data: [{ value: 0.5 }] }]]),
    }), noTextures, []);
    expect(faded.transparent).toBe(true);
    expect(faded.depthWrite).toBe(true);
    expect(faded.alphaTest).toBe(BLENDED_ALPHA);
  });

  it("gives blades and shield shells the blend their texture asks for", async () => {
    const drawn = async (txi: string) => {
      const found = entry("skin", "2d");
      found.alpha = resolveAlpha({ txi: new TXI(txi), hasAlpha: true, headerAlphaTest: 0.8 });
      const textures = { load: async () => found, animate: (): void => undefined } as unknown as GpuTextureCache;
      const pending: Promise<void>[] = [];
      const blade = createOdysseyMaterial(meshNode({ textureMap1: "skin", nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Saber }), textures, pending);
      const shell = buildForceShieldMesh(new Mesh(new Geometry(), new Material()), "skin", textures).material;
      await Promise.all(pending);
      for (let i = 0; i < 10; i++) await Promise.resolve();
      return [blade, shell].map((material) => [material.blending, material.depthWrite]);
    };
    expect(await drawn("blending additive")).toEqual([["additive", false], ["additive", false]]);
    expect(await drawn("")).toEqual([["normal", true], ["normal", true]]);
  });

  it("marks hologram materials transparent and keeps hide-in-hologram parts hidden", async () => {
    const pending: Promise<void>[] = [];
    const shown = createOdysseyMaterial(meshNode(), noTextures, pending, { hologram: true });
    const hidden = createOdysseyMaterial(meshNode({ hideInHolograms: 1 }), noTextures, pending, { hologram: true });
    const normal = createOdysseyMaterial(meshNode({ hideInHolograms: 1 }), noTextures, pending);
    await Promise.all(pending);
    expect(shown.defines.USE_HOLOGRAM).toBe(true);
    expect(shown.transparent).toBe(true);
    expect(shown.visible).toBe(true);
    expect(hidden.visible).toBe(false);
    expect(normal.visible).toBe(true);
    expect(normal.defines.USE_HOLOGRAM).toBeUndefined();
  });

  it("composes the hologram output", () => {
    const source = createShaderComposer().compose(odysseyStaticSource, { USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_HOLOGRAM: true, USE_HOLO_TEXTURE: true, HOLOMAP_BINDING: 0, MAP_BINDING: 2 });
    expect(source).toContain("textureSample(holoTexture, holoSampler, holoRay.xy)");
    expect(source).toContain("return hologram(color.rgb, holo,");
  });

  it("shows holograms through the game's animated hologram texture, dimming the scene behind", async () => {
    const holo = entry("holotex", "2d");
    const animate = jest.fn();
    const textures = { load: async (name: string) => name === "holotex" ? holo : null, animate } as unknown as GpuTextureCache;
    const pending: Promise<void>[] = [];
    const material = createOdysseyMaterial(meshNode(), textures, pending, { hologram: true });
    await Promise.all(pending);
    expect(material.textures.get("holoMap")?.texture).toBe(holo.uploaded.texture);
    expect(animate).toHaveBeenCalledWith(material, holo, "holoMap");
    expect(material.blending).toBe("premultiplied");
    expect(material.depthWrite).toBe(true);
  });

  it("mixes reflections into skinned bodies in the second game only", () => {
    const skin = { nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh | OdysseyModelNodeType.Skin };
    const previous = ApplicationProfile.GameKey;
    try {
      ApplicationProfile.GameKey = GameEngineType.TSL;
      expect(createOdysseyMaterial(meshNode(skin), noTextures, []).defines.USE_ENVMAP_MIX).toBe(true);
      expect(createOdysseyMaterial(meshNode(), noTextures, []).defines.USE_ENVMAP_MIX).toBeUndefined();
      ApplicationProfile.GameKey = GameEngineType.KOTOR;
      expect(createOdysseyMaterial(meshNode(skin), noTextures, []).defines.USE_ENVMAP_MIX).toBeUndefined();
    } finally {
      ApplicationProfile.GameKey = previous;
    }
  });

  it("lets an object envmap win over the TXI and mask with texture alpha", async () => {
    const txi = new TXI("");
    txi.envMapTexture = "cm_txi";
    const loaded: string[] = [];
    const diffuse = entry("skin", "2d", txi);
    diffuse.alpha.transparent = true;
    diffuse.alpha.alphaTest = 0.5;
    diffuse.alpha.ignoreAlpha = false;
    const textures = {
      defaultEnvMap: "CM_Area",
      load: async (name: string) => { loaded.push(name); return name.startsWith("cm_") ? entry(name, "cube") : diffuse; },
      animate: (): void => undefined,
    } as unknown as GpuTextureCache;
    const material = new Material();
    await applyOdysseyTextures(material, "skin", "", textures, "", "DEFAULT");
    expect(loaded).toEqual(["skin", "cm_area"]);
    expect(material.defines.USE_ENVMAP).toBe(true);
    expect(material.transparent).toBe(false);
    expect(material.alphaTest).toBe(0);
    expect(material.params[1]).toBe(1);
  });

  it("goes by the area's map for DEFAULT and blank object envmaps", () => {
    expect(resolveObjectEnvMap("DEFAULT", "CM_Area")).toBe("cm_area");
    expect(resolveObjectEnvMap("", "CM_Area")).toBe("");
    expect(resolveObjectEnvMap("CM_Own", "CM_Area")).toBe("cm_own");
    expect(resolveObjectEnvMap(undefined, "CM_Area")).toBeUndefined();
    expect(resolveObjectEnvMap("DEFAULT", "")).toBeUndefined();
    expect(resolveObjectEnvMap("", "")).toBeUndefined();
    expect(resolveObjectEnvMap("CM_Own", "")).toBe("cm_own");
  });

  const skinned = async (areaMap: string, objectMap: string | undefined) => {
    const shiny = new TXI("");
    shiny.envMapTexture = "cm_txi";
    const fur = entry("fur", "2d");
    fur.alpha.alphaTest = 0.5;
    fur.alpha.ignoreAlpha = false;
    const textures = {
      defaultEnvMap: areaMap,
      load: async (name: string) => name === "cm_missing" ? null : name.startsWith("cm_") ? entry(name, "cube") : name === "fur" ? fur : entry(name, "2d", shiny),
      animate: (): void => undefined,
    } as unknown as GpuTextureCache;
    const draw = async (map: string) => {
      const material = new Material();
      await applyOdysseyTextures(material, map, "", textures, "", objectMap);
      return { env: (material.textures.get("envMap")?.texture as unknown as { name: string } | undefined)?.name, cut: material.alphaTest, solid: material.params[1] };
    };
    return { metal: await draw("metal"), fur: await draw("fur") };
  };

  it.each(["DEFAULT", ""])("keeps the texture's own map and cut-outs where the area has no map (object envmap '%s')", async (objectMap) => {
    const { metal, fur } = await skinned("", objectMap);
    expect(metal.env).toBe("cm_txi");
    expect(fur).toEqual({ env: undefined, cut: 0.5, solid: 0 });
  });

  it("takes the texture's map away for a blank object envmap where the area has one", async () => {
    const { metal, fur } = await skinned("CM_Area", "");
    expect(metal.env).toBeUndefined();
    expect(fur).toEqual({ env: undefined, cut: 0, solid: 1 });
  });

  it("changes nothing when the object's map isn't in the game files", async () => {
    const { metal, fur } = await skinned("", "CM_Missing");
    expect(metal.env).toBe("cm_txi");
    expect(fur.cut).toBe(0.5);
  });
});

describe("force shields", () => {
  it("builds an additive, unlit shell sharing the skinned mesh's geometry and palette", async () => {
    const source = new Mesh(new Geometry(), new Material());
    source.skin = new Skin(4);
    source.position.set(1, 2, 3);
    const textures = { defaultEnvMap: "", load: async (name: string) => entry(name, "2d"), animate: (): void => undefined } as unknown as GpuTextureCache;
    const shell = buildForceShieldMesh(source, "FX_TEX_01", textures);
    expect(shell.geometry).toBe(source.geometry);
    expect(shell.skin).toBe(source.skin);
    expect(shell.position.toArray()).toEqual([1, 2, 3]);
    expect(shell.castShadow).toBe(false);
    expect(shell.material.defines.USE_FORCE_SHIELD).toBe(true);
    expect(shell.material.blending).toBe("additive");
    expect(shell.material.depthWrite).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(shell.material.visible).toBe(true);
    expect(shell.material.defines.USE_LIGHTING).toBeUndefined();
    expect((shell.material.textures.get("map")?.texture as unknown as { name: string }).name).toBe("fx_tex_01");
  });

  it("pushes shell vertices out along the normal", () => {
    const source = createShaderComposer().compose(odysseyStaticSource, { USE_NORMAL: true, USE_UV: true, USE_FORCE_SHIELD: true });
    expect(source).toContain("position = position + input.normal * 0.02;");
  });
});

describe("dirt", () => {
  const dirtNode = (extra: Record<string, unknown> = {}) => ({
    name: "floor", nodeType: OdysseyModelNodeType.Header | OdysseyModelNodeType.Mesh, flagRender: true,
    vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2], textureMap1: "", diffuse: { r: 1, g: 1, b: 1 },
    controllers: new Map(), position: new Vector3(), quaternion: new Quaternion(), children: [],
    dirtEnabled: 1, dirtTexture: 2, dirtCoordSpace: 1, ...extra,
  }) as any;
  const dirtTextures = (slots: string[], add = false) => {
    const asked: number[] = [];
    const textures = {
      load: async (): Promise<null> => null,
      animate: (): void => undefined,
      dirtTexture: async (slot: number) => { asked.push(slot); return slots[slot] ? { texture: { name: slots[slot] } as never, add } : null; },
    } as unknown as GpuTextureCache;
    return { textures, asked };
  };

  it("binds the node's dirt volume, world space, subtracting", async () => {
    const { textures, asked } = dirtTextures(["", "dirtytex2"]);
    const pending: Promise<void>[] = [];
    const material = createOdysseyMaterial(dirtNode(), textures, pending);
    await Promise.all(pending);
    expect(asked).toEqual([1]);
    expect(material.defines.USE_DIRT).toBe(true);
    expect((material.textures.get("dirtMap")?.texture as unknown as { name: string }).name).toBe("dirtytex2");
    expect(material.textures.get("dirtMap")?.dimension).toBe("3d");
    expect(material.textures.get("dirtMap")?.sampler?.addressModeW).toBe("repeat");
    expect(material.params[13]).toBe(1);
    expect(material.params[14]).toBe(-1);
  });

  it("adds an adding layer's dirt", async () => {
    const { textures } = dirtTextures(["", "dirtytex2"], true);
    const pending: Promise<void>[] = [];
    const material = createOdysseyMaterial(dirtNode(), textures, pending);
    await Promise.all(pending);
    expect(material.params[14]).toBe(1);
  });

  it("uses object space for any other coord space and skips missing textures and undirtied nodes", async () => {
    const { textures, asked } = dirtTextures(["dirtytex"]);
    const pending: Promise<void>[] = [];
    const uvSpace = createOdysseyMaterial(dirtNode({ dirtTexture: 1, dirtCoordSpace: 0 }), textures, pending);
    const missing = createOdysseyMaterial(dirtNode({ dirtTexture: 3 }), textures, pending);
    const clean = createOdysseyMaterial(dirtNode({ dirtEnabled: 0 }), textures, pending);
    await Promise.all(pending);
    expect(uvSpace.defines.USE_DIRT).toBe(true);
    expect(uvSpace.params[13]).toBe(0);
    expect(missing.defines.USE_DIRT).toBeUndefined();
    expect(missing.visible).toBe(true);
    expect(clean.defines.USE_DIRT).toBeUndefined();
    expect(asked).toEqual([0, 2]);
  });

  it("composes dirt added to or subtracted from the diffuse before lighting", () => {
    const source = createShaderComposer().compose(odysseyStaticSource, { USE_NORMAL: true, USE_UV: true, USE_LIGHTING: true, USE_DIRT: true, DIRTMAP_BINDING: 0 });
    const dirt = source.indexOf("rgb = max(rgb + dirt.rgb * material.params3.w, vec3<f32>(0.0));");
    expect(dirt).toBeGreaterThan(source.indexOf("var rgb = color.rgb;"));
    const lit = source.indexOf("rgb = rgb * clamp(light * material.params8.rgb");
    expect(lit).toBeGreaterThan(-1);
    expect(dirt).toBeLessThan(lit);
    expect(source).toContain("texture_3d<f32>");
    expect(source).toContain("out.dirtCoord = dirt_coord(position, world.xyz, out.uv,");
    expect(reflectBindings(source).some((b) => b.group === 2 && b.binding === 0)).toBe(true);
  });
});
