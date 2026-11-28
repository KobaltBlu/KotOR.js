/**
 * @jest-environment node
 *
 * Odyssey material features on the WebGPU path: environment cube maps
 * (TXI envmaptexture / "DEFAULT") and MDL animated UVs.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Quaternion, Vector3 } from "@math";
import { Material, createShaderComposer, reflectBindings } from "@gpu";
import { TXI } from "@core/resource/TXI";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { applyOdysseyTextures, createOdysseyMaterial, resolveEnvMapName } from "@engine/render/gpu/GpuModelBuilder";
import { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";

function fakeDevice(): GPUDevice {
  return {
    createShaderModule: jest.fn(() => ({})),
    createBindGroupLayout: jest.fn(() => ({})),
    createSampler: jest.fn(() => ({})),
  } as unknown as GPUDevice;
}

function entry(name: string, dimension: "2d" | "cube", txi = new TXI("")) {
  const uploaded = { texture: { name } as never, dimension, compressed: false, hasAlpha: true };
  return { name, uploaded, frames: [uploaded], fps: 1, txi, alpha: { transparent: false, alphaTest: 0, ignoreAlpha: true, additive: false, decal: false } };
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

  it("ignores a 2D texture named as an envmap", async () => {
    const txi = new TXI("");
    txi.envMapTexture = "flat";
    const textures = {
      defaultEnvMap: "",
      load: async (name: string) => entry(name, "2d", txi),
      animate: (): void => undefined,
    } as unknown as GpuTextureCache;
    const material = new Material();
    await applyOdysseyTextures(material, "metal", "", textures);
    expect(material.defines.USE_ENVMAP).toBeUndefined();
  });

  it("orders the cube map before the lightmap and diffuse map in group 2", () => {
    const composer = createShaderComposer();
    const group2 = (defines: Record<string, boolean>) => reflectBindings(composer.compose(odysseyStaticSource, defines))
      .filter((b) => b.group === 2).map((b) => [b.binding, b.name]);
    expect(group2({ USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_ENVMAP: true })).toEqual([
      [0, "envTexture"], [1, "envSampler"], [2, "mapTexture"], [3, "mapSampler"],
    ]);
    expect(group2({ USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_ENVMAP: true, USE_LIGHTMAP: true })).toEqual([
      [0, "envTexture"], [1, "envSampler"], [2, "lightmapTexture"], [3, "lightmapSampler"], [4, "mapTexture"], [5, "mapSampler"],
    ]);
  });
});

describe("animated UVs", () => {
  it("advances the offset and jitter phase once per frame into params2", () => {
    const cache = new GpuTextureCache(fakeDevice(), true);
    const material = new Material();
    cache.animateUV(material, 0.25, -0.5, 0.1, 0.2);
    expect(material.params[9]).toBeCloseTo(0.1, 6);
    cache.updateAnimations(0);
    cache.updateAnimations(0.016);
    expect(Array.from(material.params.slice(7, 11)).map((v) => +v.toFixed(5))).toEqual([0.5, 0, 0.1, 0.4]);
    cache.updateAnimations(0.016);
    expect(+material.params[7].toFixed(5)).toBe(0.75);
    cache.stopUVAnimation(material);
    cache.updateAnimations(0.016);
    expect(+material.params[7].toFixed(5)).toBe(0.75);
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
