/**
 * @jest-environment node
 *
 * Enhanced Water (Advanced Graphics menu, stored in the INI) swaps the
 * shading of every water material in place: the same meshes and textures,
 * moving waves, Fresnel reflection and depth-based clarity, and back to the
 * original water when it is turned off. Water Refraction draws the scene
 * under it in the shader, bent by the waves and absorbed by its depth.
 * Shoreline Foam swaps the plain foam band for foam by vertical depth:
 * a ragged shore line, lines lapping in and wakes behind waders.
 */
import { describe, expect, it } from "@jest/globals";
import { Material, createShaderComposer } from "@gpu";
import { TXI } from "@core/resource/TXI";
import { applyWater } from "@engine/render/gpu/GpuModelBuilder";
import { enhancedWaterActive, setEnhancedWater, setWaterFoam, setWaterRefraction, waterFoamActive, waterMaterialCount, waterRefractionActive } from "@engine/render/gpu/gpuWater";
import { INI_ENHANCED_WATER, INI_WATER_FOAM, INI_WATER_REFRACTION, enhancedWaterEnabled, waterFoamEnabled, waterRefractionEnabled } from "@engine/render/gpu/enhancedWaterOption";
import { ENHANCED_GRAPHICS_PRESETS, findEnhancedGraphicsOption } from "@engine/render/gpu/enhancedGraphicsOptions";
import { ALL_ENHANCED, GRAPHICS_KEYS, ORIGINAL_GRAPHICS } from "@engine/machinima/graphicsOverrides";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";
import odysseyWaterSource from "@engine/render/gpu/shaders/odysseyWater.wgsl";
import softParticlesSource from "@engine/render/gpu/shaders/softParticles.wgsl";

const ini = (value: unknown) => ({ getProperty: (key: string) => (key === INI_ENHANCED_WATER ? value : undefined) });

const bump = () => ({ name: "water_b", kind: "tga", txi: new TXI(""), uploaded: { texture: {}, dimension: "2d" } }) as any;

function waterMaterial(): Material {
  const material = new Material();
  material.setTexture("bumpMap", { texture: {} as never, dimension: "2d" });
  material.defines.USE_BUMPMAP = true;
  applyWater(material, bump(), 1);
  return material;
}

describe("enhancedWaterOption", () => {
  it("is off unless the INI turns it on", () => {
    expect(enhancedWaterEnabled(ini(undefined))).toBe(false);
    expect(enhancedWaterEnabled(null)).toBe(false);
    expect(enhancedWaterEnabled(ini("0"))).toBe(false);
    expect(enhancedWaterEnabled(ini("false"))).toBe(false);
    expect(enhancedWaterEnabled(ini("1"))).toBe(true);
    expect(enhancedWaterEnabled(ini(1))).toBe(true);
  });
});

describe("enhanced water swap", () => {
  it("switches existing and later water materials in place and back", () => {
    setEnhancedWater(false);
    const before = waterMaterial();
    const key = before.pipelineStateKey();
    expect(before.defines.USE_WATER_ENHANCED).toBeUndefined();
    expect(before.readsSceneDepth).toBe(false);

    setEnhancedWater(true);
    expect(enhancedWaterActive()).toBe(true);
    expect(before.defines.USE_WATER_ENHANCED).toBe(true);
    expect(before.readsSceneDepth).toBe(true);
    expect(before.pipelineStateKey()).not.toBe(key);
    // Blending and depth stay the original water's.
    expect(before.blending).toBe("premultiplied");
    expect(before.depthWrite).toBe(true);

    const after = waterMaterial();
    expect(after.defines.USE_WATER_ENHANCED).toBe(true);
    expect(after.readsSceneDepth).toBe(true);
    expect(waterMaterialCount()).toBeGreaterThanOrEqual(2);

    setEnhancedWater(false);
    expect(before.defines.USE_WATER_ENHANCED).toBeUndefined();
    expect(after.readsSceneDepth).toBe(false);
    expect(before.pipelineStateKey()).toBe(key);
  });

  it("composes the enhanced water path in place of the original mix", () => {
    const composer = createShaderComposer();
    composer.register("odyssey_soft_particles", softParticlesSource);
    composer.register("odyssey_water", odysseyWaterSource);
    const defines = {
      USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_ENVMAP: true, USE_BUMPMAP: true, USE_WATER: true, USE_LIGHTING: true,
      BUMPMAP_BINDING: 0, ENVMAP_BINDING: 2, MAP_BINDING: 4,
    };
    const original = composer.compose(odysseyStaticSource, defines);
    expect(original).not.toContain("water_shade(");
    expect(original).not.toContain("sceneDepth");

    const source = composer.compose(odysseyStaticSource, { ...defines, USE_WATER_ENHANCED: true });
    expect(source).toContain("fn water_surface(");
    expect(source).toContain("var sceneDepth: texture_depth_2d;");
    expect(source).toContain("n = waterSurface.normal;");
    expect(source).not.toContain("rgb = mix(rgb, env, 1.0 - textureAlpha);");
    // The waves feed the reflection, and the premultiply still follows the fog.
    expect(source.indexOf("n = waterSurface.normal;")).toBeLessThan(source.indexOf("let reflected = probe_direction(input.worldPosition, reflect(viewRay, n)"));
    expect(source.indexOf("let water = water_shade(")).toBeLessThan(source.indexOf("rgb = apply_fog("));
    expect(source.indexOf("rgb = rgb * color.a;")).toBeGreaterThan(source.indexOf("rgb = apply_fog("));
  });
});

describe("water refraction", () => {
  const refractionIni = (value: unknown) => ({ getProperty: (key: string) => (key === INI_WATER_REFRACTION ? value : undefined) });

  it("is off unless the INI turns it on, and on in the presets that turn every reflection on", () => {
    expect(waterRefractionEnabled(refractionIni(undefined))).toBe(false);
    expect(waterRefractionEnabled(refractionIni("1"))).toBe(true);
    const option = findEnhancedGraphicsOption(INI_WATER_REFRACTION)!;
    expect(option.values).toEqual(["Off", "On"]);
    expect(option.defaultValue).toBe(0);
    const byName = (name: string) => ENHANCED_GRAPHICS_PRESETS.find((p) => p.name === name)!.values[INI_WATER_REFRACTION];
    expect(byName("Original")).toBe(0);
    expect(byName("Balanced")).toBe(0);
    expect(byName("Ultra")).toBe(1);
    expect(GRAPHICS_KEYS.waterRefraction).toBe(INI_WATER_REFRACTION);
    expect(ALL_ENHANCED.waterRefraction).toBe(1);
    expect(ORIGINAL_GRAPHICS.waterRefraction).toBe(0);
  });

  it("reads the opaque scene colour only on enhanced water with refraction on", () => {
    setEnhancedWater(false);
    setWaterRefraction(true);
    const water = waterMaterial();
    expect(water.defines.USE_WATER_REFRACTION).toBeUndefined();
    expect(water.readsSceneColor).toBe(false);

    setEnhancedWater(true);
    expect(waterRefractionActive()).toBe(true);
    expect(water.defines.USE_WATER_REFRACTION).toBe(true);
    expect(water.readsSceneColor).toBe(true);
    expect(waterMaterial().readsSceneColor).toBe(true);

    setWaterRefraction(false);
    expect(water.defines.USE_WATER_REFRACTION).toBeUndefined();
    expect(water.readsSceneColor).toBe(false);
    expect(water.readsSceneDepth).toBe(true);
    setEnhancedWater(false);
  });

  it("draws the scene behind bent and absorbed, and adds it after the fog", () => {
    const composer = createShaderComposer();
    composer.register("odyssey_soft_particles", softParticlesSource);
    composer.register("odyssey_water", odysseyWaterSource);
    const defines = {
      USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_BUMPMAP: true, USE_WATER: true, USE_WATER_ENHANCED: true,
      BUMPMAP_BINDING: 0, MAP_BINDING: 2,
    };
    const plain = composer.compose(odysseyStaticSource, defines);
    expect(plain).not.toContain("opaqueColor");
    // Without refraction the absorption still colours deep water.
    expect(plain).toContain("exp(-thickness * water_absorption(body))");

    const source = composer.compose(odysseyStaticSource, { ...defines, USE_WATER_REFRACTION: true });
    expect(source).toContain("@group(0) @binding(10) var opaqueColor: texture_2d<f32>;");
    expect(source).toContain("let refracted = water_refraction(fragCoord, n, up, distance, thickness);");
    // Shifts that land in front of the water fall back to the unshifted scene.
    expect(source).toContain("if (depth <= 0.0) {");
    expect(source.indexOf("rgb = (rgb + water.behind) * water.edge;")).toBeGreaterThan(source.indexOf("rgb = rgb * color.a;"));
    expect(source.indexOf("rgb = rgb * color.a;")).toBeGreaterThan(source.indexOf("rgb = apply_fog("));
    // Unfogged water has no frame sampler, so the copy is filtered by hand.
    const unfogged = composer.compose(odysseyStaticSource, { ...defines, USE_WATER_REFRACTION: true, IGNORE_FOG: true });
    expect(unfogged).not.toContain("fogVolumeSampler");
    expect(unfogged).toContain("fn water_opaque_color(");
  });
});

describe("shoreline foam", () => {
  const foamIni = (value: unknown) => ({ getProperty: (key: string) => (key === INI_WATER_FOAM ? value : undefined) });

  it("is off unless the INI turns it on, and on in the presets that turn everything on", () => {
    expect(waterFoamEnabled(foamIni(undefined))).toBe(false);
    expect(waterFoamEnabled(foamIni("1"))).toBe(true);
    const option = findEnhancedGraphicsOption(INI_WATER_FOAM)!;
    expect(option.values).toEqual(["Off", "On"]);
    expect(option.defaultValue).toBe(0);
    const byName = (name: string) => ENHANCED_GRAPHICS_PRESETS.find((p) => p.name === name)!.values[INI_WATER_FOAM];
    expect(byName("Original")).toBe(0);
    expect(byName("Ultra")).toBe(1);
    expect(GRAPHICS_KEYS.waterFoam).toBe(INI_WATER_FOAM);
    expect(ALL_ENHANCED.waterFoam).toBe(1);
    expect(ORIGINAL_GRAPHICS.waterFoam).toBe(0);
  });

  it("swaps the foam on enhanced water only, in place and back", () => {
    setEnhancedWater(false);
    setWaterFoam(true);
    const water = waterMaterial();
    expect(water.defines.USE_WATER_FOAM).toBeUndefined();
    setEnhancedWater(true);
    expect(waterFoamActive()).toBe(true);
    expect(water.defines.USE_WATER_FOAM).toBe(true);
    expect(waterMaterial().defines.USE_WATER_FOAM).toBe(true);
    setWaterFoam(false);
    expect(water.defines.USE_WATER_FOAM).toBeUndefined();
    expect(water.defines.USE_WATER_ENHANCED).toBe(true);
    setEnhancedWater(false);
  });

  it("measures foam by vertical depth in place of the plain band", () => {
    const composer = createShaderComposer();
    composer.register("odyssey_soft_particles", softParticlesSource);
    composer.register("odyssey_water", odysseyWaterSource);
    const defines = {
      USE_NORMAL: true, USE_UV: true, USE_MAP: true, USE_BUMPMAP: true, USE_WATER: true, USE_WATER_ENHANCED: true,
      BUMPMAP_BINDING: 0, MAP_BINDING: 2,
    };
    const plain = composer.compose(odysseyStaticSource, defines);
    expect(plain).toContain("let shore = 1.0 - smoothstep(0.0, WATER_FOAM_DEPTH, thickness);");
    expect(plain).not.toContain("fn water_foam(");
    const source = composer.compose(odysseyStaticSource, { ...defines, USE_WATER_FOAM: true });
    expect(source).toContain("let depth = thickness * max(abs(dot(v, up)), 0.1);");
    expect(source).toContain("let foam = water_foam(position, depth, distance, height, frame.time.x) * WATER_FOAM_OPACITY;");
    expect(source).not.toContain("let shore = 1.0 - smoothstep(0.0, WATER_FOAM_DEPTH, thickness);");
    // Wakes come from the ripple rings.
    expect(source).toContain("let wake = water_ripple_foam(position, time)");
  });
});
