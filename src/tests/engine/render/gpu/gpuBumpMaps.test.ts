/**
 * @jest-environment node
 *
 * Which meshes show their bump map, and what it does to them.
 */
import { afterEach, describe, expect, it } from "@jest/globals";
import { Material, createShaderComposer } from "@gpu";
import { TXI } from "@core/resource/TXI";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";
import { applyOdysseyTextures, bumpMapUse, hasBumpFrame, type BumpMesh } from "@engine/render/gpu/GpuModelBuilder";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";

const { KOTOR, TSL } = GameEngineType;
const mesh: BumpMesh = { frame: true };

afterEach(() => { ApplicationProfile.GameKey = KOTOR; });

describe("bumpMapUse", () => {
  it("bends the reflection of a texture with its own envmap and lights the others", () => {
    expect(bumpMapUse({ frame: true }, true)).toBe("reflection");
    expect(bumpMapUse({ frame: true }, false)).toBe("light");
  });

  it("needs the directions stored in the model", () => {
    for (const reflective of [true, false]) expect(bumpMapUse({ frame: false }, reflective)).toBe("none");
  });
});

describe("hasBumpFrame", () => {
  it("wants a direction for every vertex", () => {
    const tangent1 = { tangents: [1, 0, 0], bitangents: [0, 1, 0], normals: [0, 0, 1] };
    expect(hasBumpFrame({ vertices: [0, 0, 0], tangent1 } as never)).toBe(true);
    expect(hasBumpFrame({ vertices: [0, 0, 0, 1, 1, 1], tangent1 } as never)).toBe(false);
    expect(hasBumpFrame({ vertices: [0, 0, 0], tangent1: { tangents: [], bitangents: [], normals: [] } } as never)).toBe(false);
  });
});

describe("bump-mapped materials", () => {
  const cache = (diffuse: string, bump = "", alpha: object = {}): GpuTextureCache => {
    const textures: Record<string, unknown> = {
      skin: { uploaded: { texture: {}, dimension: "2d" }, txi: new TXI(diffuse), alpha: { alphaTest: 0, ...alpha }, kind: "tpc" },
      skinb: { uploaded: { texture: {}, dimension: "2d" }, txi: new TXI(bump), alpha: {}, kind: "tpc" },
      cm: { uploaded: { texture: {}, dimension: "cube" }, txi: new TXI(""), alpha: {}, kind: "tpc" },
      objectcm: { uploaded: { texture: {}, dimension: "cube" }, txi: new TXI(""), alpha: {}, kind: "tpc" },
    };
    return { load: async (name: string) => textures[name] ?? null, loadLightmap: async () => ({ layer: 0 }), bindLightmap: (): void => undefined, animate: (): void => undefined, defaultEnvMap: "" } as unknown as GpuTextureCache;
  };
  const build = async (textures: GpuTextureCache, bumpMesh: BumpMesh, envMapOverride = "", lightmap = "") => {
    const material = new Material();
    await applyOdysseyTextures(material, "skin", lightmap, textures, "", envMapOverride, false, bumpMesh);
    return material;
  };

  it("lights and shines a texture without its own envmap, whatever the object's", async () => {
    const material = await build(cache("bumpmaptexture skinb", "", { transparent: true, alphaTest: 0.5 }), mesh, "objectcm");
    expect(material.defines).toMatchObject({ BUMPED: true, USE_NORMALMAP: true, USE_BUMP_FRAME: true });
    expect(material.defines.USE_ENVMAP).toBeUndefined();
    // Its alpha is how little it shines, so it draws solid.
    expect([material.transparent, material.alphaTest, material.params[1]]).toEqual([false, 0, 1]);
    expect(Array.from(material.params.slice(38, 42))).toEqual([1, 1, 1, 1]);
  });

  it("leaves the light alone on a texture with its own envmap", async () => {
    const material = await build(cache("envmaptexture cm\nbumpmaptexture skinb"), mesh);
    expect(material.defines).toMatchObject({ USE_NORMALMAP: true, USE_BUMP_FRAME: true, USE_ENVMAP: true });
    expect(material.defines.BUMPED).toBeUndefined();
  });

  it("draws bump maps in TSL as in K1", async () => {
    ApplicationProfile.GameKey = TSL;
    const wall = await build(cache("envmaptexture cm\nbumpmaptexture skinb"), mesh);
    expect(wall.defines).toMatchObject({ USE_NORMALMAP: true, USE_BUMP_FRAME: true, USE_ENVMAP: true });
    expect(wall.defines.BUMPED).toBeUndefined();
    const creature = await build(cache("bumpmaptexture skinb"), mesh, "objectcm");
    expect(creature.defines).toMatchObject({ BUMPED: true, USE_NORMALMAP: true, USE_LIGHTING: true });
    expect(creature.defines.USE_ENVMAP).toBeUndefined();
  });

  it("takes the shine and light strength from the bump texture's own TXI", async () => {
    const material = await build(cache("bumpmaptexture skinb", "specularcolor .5 .25 1\nspecularbumpintensity 2\ndiffusebumpintensity .5"), mesh);
    expect(Array.from(material.params.slice(38, 42))).toEqual([0.5, 1, 0.5, 2]);
    const dull = await build(cache("bumpmaptexture skinb", "isspecularbumpmap 0\nisdiffusebumpmap 0"), mesh);
    expect(Array.from(dull.params.slice(38, 42))).toEqual([0, 0, 0, 0]);
  });

  it("drops the bump map when the material is given a texture without one", async () => {
    const material = await build(cache("bumpmaptexture skinb"), mesh);
    await applyOdysseyTextures(material, "skin", "", cache(""), "", "", false, mesh);
    expect(material.textures.has("bumpMap")).toBe(false);
    expect(material.defines.BUMPED).toBeUndefined();
  });
});

describe("bump maps in the shader", () => {
  const base = { USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_NORMALMAP: true, USE_BUMP_FRAME: true, BUMPMAP_BINDING: 0, MAP_BINDING: 2 };
  const compose = (defines: object) => createShaderComposer().compose(odysseyStaticSource, { ...base, ...defines });

  it("shines narrowly by the texture's alpha when lit, broadly over a bake", () => {
    expect(compose({ BUMPED: true, USE_LIGHTING: true })).toContain("bump_light(input, material, bump, 16.0)");
    const baked = compose({ BUMPED: true, USE_LIGHTMAP: true });
    expect(baked).toContain("bump_light(input, material, bump, 1.0).shine");
    expect(baked).not.toContain("bump_light(input, material, bump, 16.0)");
  });

  it("shades with the plain normal when only the reflection bends", () => {
    const source = compose({ USE_LIGHTING: true, USE_ENVMAP: true });
    expect(source).toContain("object_light_irradiance(object, input.worldPosition, litNormal)");
    expect(source).toContain("var litNormal = flatNormal;");
    expect(source).not.toContain("fn bump_light");
  });
});
