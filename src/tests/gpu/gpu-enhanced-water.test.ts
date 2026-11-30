/**
 * @jest-environment node
 *
 * Enhanced Water (Advanced Graphics menu, stored in the INI) swaps the
 * shading of every water material in place: the same meshes and textures,
 * moving waves, Fresnel reflection and depth-based clarity, and back to the
 * original water when it is turned off.
 */
import { describe, expect, it } from "@jest/globals";
import { Material, createShaderComposer } from "@gpu";
import { TXI } from "@core/resource/TXI";
import { applyWater } from "@engine/render/gpu/GpuModelBuilder";
import { enhancedWaterActive, setEnhancedWater, waterMaterialCount } from "@engine/render/gpu/GpuWater";
import { INI_ENHANCED_WATER, enhancedWaterEnabled } from "@engine/render/gpu/enhancedWaterOption";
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
