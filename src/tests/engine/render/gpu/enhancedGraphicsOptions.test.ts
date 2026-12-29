/**
 * @jest-environment node
 *
 * The Enhanced Graphics menu lists every graphics feature the original game
 * does not have, each stored in the INI as the index of its value and off
 * (the original look) by default, and a switch for each of the original's
 * screen effects, on by default. The minigame side bars are not the
 * original's, but on by default too.
 */
import { describe, expect, it } from "@jest/globals";
import {
  ENHANCED_GRAPHICS_OPTIONS,
  ENHANCED_GRAPHICS_CATEGORIES,
  ENHANCED_GRAPHICS_PRESETS,
  CATEGORY_LIGHTING,
  CATEGORY_REFLECTIONS,
  CATEGORY_WORLD,
  CATEGORY_SCREEN_EFFECTS,
  enhancedGraphicsOptionsForCategory,
  enhancedGraphicsDetails,
  isSelectorOption,
  matchingPreset,
  presetCovers,
  stepOptionValue,
  enhancedGraphicsValue,
  readEnhancedGraphicsValue,
  INI_TONE_MAPPING,
  INI_TEXTURE_UPSCALING,
  findEnhancedGraphicsOption,
  storedEnhancedGraphicsValue,
  INI_BLOOM,
  INI_CINEMA_GRAIN,
  INI_CINEMA_GRAIN_STRENGTH,
  INI_FILM_GLOW,
  INI_FILM_GLOW_STRENGTH,
  INI_CHROMATIC_ABERRATION,
  INI_CHROMATIC_ABERRATION_STRENGTH,
  INI_DEPTH_OF_FIELD,
  INI_DEPTH_OF_FIELD_STRENGTH,
  effectStrength,
  INI_FILM_GRAIN,
  INI_GRASS,
  INI_LENS_FLARES,
  INI_MINIGAME_SIDE_BARS,
  iniSwitch,
  screenEffectSwitches,
  enhancedGraphicsOptionAvailable,
  INI_COLOR_TINT,
  INI_FURY_OVERLAY,
  INI_VISION_WARP,
  INI_GRASS_QUALITY,
  INI_GRASS_DISTANCE,
  INI_LIGHT_COUNT,
  lightCountLimit,
  INI_TEMPORAL_AA,
  setDeviceGraphicsDefaults,
  deviceGraphicsDefaults,
} from "@engine/render/gpu/enhancedGraphicsOptions";
import { OdysseyLightSettings } from "@engine/render/OdysseyLightSettings";
import { GRASS_DETAIL_HIGH, grassDetail } from "@engine/render/gpu/grassDetail";
import { INI_VOLUMETRIC_FOG } from "@engine/render/gpu/volumetricFogOption";
import { INI_ENHANCED_WATER } from "@engine/render/gpu/enhancedWaterOption";

function ini(values: Record<string, unknown>) {
  return { getProperty: (key: string) => values[key] };
}

describe("enhanced graphics options", () => {
  it("default to the original look: new features off, the original's screen effects on, grass at High", () => {
    const grassLevels = [INI_GRASS_QUALITY, INI_GRASS_DISTANCE];
    for (const option of ENHANCED_GRAPHICS_OPTIONS) {
      // How strong an effect is says nothing while the effect is off.
      if (option.slider) continue;
      const original = grassLevels.includes(option.key) ? 2 : option.category === CATEGORY_SCREEN_EFFECTS ? 1 : 0;
      expect(readEnhancedGraphicsValue(ini({}), option)).toBe(original);
    }
    expect(grassDetail(enhancedGraphicsValue(ini({}), INI_GRASS_QUALITY), enhancedGraphicsValue(ini({}), INI_GRASS_DISTANCE))).toEqual(GRASS_DETAIL_HIGH);
  });

  it("switch each original screen effect on its own, all under Frame Buffer Effects", () => {
    const all = screenEffectSwitches(ini({}), true);
    expect(Object.values(all).every(Boolean)).toBe(true);
    const some = screenEffectSwitches(ini({ [INI_BLOOM]: 0, [INI_FILM_GRAIN]: "0" }), true);
    expect(some.bloom).toBe(false);
    expect(some.filmGrain).toBe(false);
    expect(some.speedBlur).toBe(true);
    const none = screenEffectSwitches(ini({}), false);
    expect(none.bloom || none.speedBlur || none.forceDistortion || none.filmGrain || none.colorTint || none.visionWarp || none.furyOverlay).toBe(false);
    // Lens flares are not a frame buffer effect.
    expect(none.lensFlares).toBe(true);
    expect(screenEffectSwitches(ini({ [INI_LENS_FLARES]: 0 }), true).lensFlares).toBe(false);
  });

  it("keeps minigames at 4:3 unless switched off, and says the original had no bars", () => {
    const option = findEnhancedGraphicsOption(INI_MINIGAME_SIDE_BARS)!;
    expect(enhancedGraphicsValue(ini({}), INI_MINIGAME_SIDE_BARS)).toBe(1);
    expect(enhancedGraphicsValue(ini({ [INI_MINIGAME_SIDE_BARS]: 0 }), INI_MINIGAME_SIDE_BARS)).toBe(0);
    expect(enhancedGraphicsDetails(option, true)).toContain("Original game: Off");
    expect(enhancedGraphicsDetails(option, false).some((l) => /Frame Buffer/.test(l))).toBe(false);
    // Presets never touch it.
    expect(ENHANCED_GRAPHICS_PRESETS.some((p) => INI_MINIGAME_SIDE_BARS in p.values)).toBe(false);
  });

  it("read the original game's on/off switches as on unless set to 0", () => {
    expect(iniSwitch(ini({}), INI_GRASS)).toBe(true);
    expect(iniSwitch(ini({ [INI_GRASS]: 1 }), INI_GRASS)).toBe(true);
    expect(iniSwitch(ini({ [INI_GRASS]: 0 }), INI_GRASS)).toBe(false);
    expect(iniSwitch(ini({ [INI_GRASS]: "0" }), INI_GRASS)).toBe(false);
    expect(iniSwitch(ini({ [INI_GRASS]: "false" }), INI_GRASS)).toBe(false);
    expect(iniSwitch(null, INI_GRASS)).toBe(true);
  });

  it("list only the video effect switches the game's videoeffects.2da uses", () => {
    // K1: security camera and droid freelook views, grain and tint only.
    const k1 = [
      { label: "VIDEO_EFFECT_SECURITY_CAMERA", enablesaturation: "1", enablescannoise: "1" },
      { label: "VIDEO_EFFECT_FREELOOK_T3M4", enablesaturation: "1", enablescannoise: "0" },
    ];
    const listed = (rows: Record<string, unknown>[]) => ENHANCED_GRAPHICS_OPTIONS.filter((o) => enhancedGraphicsOptionAvailable(o, rows)).map((o) => o.key);
    expect(listed(k1)).toContain(INI_FILM_GRAIN);
    expect(listed(k1)).toContain(INI_COLOR_TINT);
    expect(listed(k1)).not.toContain(INI_VISION_WARP);
    expect(listed(k1)).not.toContain(INI_FURY_OVERLAY);
    const tsl = [...k1, { enableclairvoyancefull: "1" }, { enablefury: "2" }];
    expect(listed(tsl)).toEqual(expect.arrayContaining([INI_VISION_WARP, INI_FURY_OVERLAY]));
    // Everything that is not a video effect stays listed.
    expect(listed([])).toEqual(expect.arrayContaining([INI_BLOOM, INI_LENS_FLARES]));
    expect(listed([])).not.toContain(INI_FILM_GRAIN);
  });

  it("have unique keys, a category, a cost and at least two values", () => {
    const keys = new Set(ENHANCED_GRAPHICS_OPTIONS.map((option) => option.key));
    expect(keys.size).toBe(ENHANCED_GRAPHICS_OPTIONS.length);
    for (const option of ENHANCED_GRAPHICS_OPTIONS) {
      expect(/^Graphics Options\./.test(option.key)).toBe(true);
      expect(option.category).toBeGreaterThanOrEqual(0);
      expect(option.category).toBeLessThan(ENHANCED_GRAPHICS_CATEGORIES.length);
      expect(["Low", "Medium", "High"]).toContain(option.cost);
      expect(option.values.length).toBeGreaterThanOrEqual(2);
      expect(option.description.length).toBeGreaterThan(0);
    }
  });

  it("keep the existing volumetric fog and water settings", () => {
    expect(enhancedGraphicsValue(ini({ [INI_VOLUMETRIC_FOG]: "1" }), INI_VOLUMETRIC_FOG)).toBe(1);
    expect(enhancedGraphicsValue(ini({ [INI_ENHANCED_WATER]: 1 }), INI_ENHANCED_WATER)).toBe(1);
    expect(enhancedGraphicsOptionsForCategory(CATEGORY_LIGHTING).map((o) => o.key)).toContain(INI_VOLUMETRIC_FOG);
    expect(enhancedGraphicsOptionsForCategory(CATEGORY_REFLECTIONS).map((o) => o.key)).toContain(INI_ENHANCED_WATER);
  });

  it("read booleans, clamp out-of-range values and ignore junk", () => {
    const option = ENHANCED_GRAPHICS_OPTIONS[0];
    expect(readEnhancedGraphicsValue(ini({ [option.key]: "true" }), option)).toBe(1);
    expect(readEnhancedGraphicsValue(ini({ [option.key]: "false" }), option)).toBe(0);
    expect(readEnhancedGraphicsValue(ini({ [option.key]: 9 }), option)).toBe(option.values.length - 1);
    expect(readEnhancedGraphicsValue(ini({ [option.key]: -3 }), option)).toBe(0);
    expect(readEnhancedGraphicsValue(ini({ [option.key]: "abc" }), option)).toBe(option.defaultValue);
  });

  it("reads 0 for a key no option has", () => {
    expect(enhancedGraphicsValue(ini({ "Graphics Options.Nothing": 1 }), "Graphics Options.Nothing")).toBe(0);
  });

  it("shows tone mapping as a None / Neutral / Filmic selector, stored as before", () => {
    const tone = findEnhancedGraphicsOption(INI_TONE_MAPPING)!;
    expect(isSelectorOption(tone)).toBe(true);
    expect(tone.values).toEqual(["None", "Neutral", "Filmic"]);
    expect(readEnhancedGraphicsValue(ini({}), tone)).toBe(0);
    expect(readEnhancedGraphicsValue(ini({ [INI_TONE_MAPPING]: 2 }), tone)).toBe(2);
    expect(storedEnhancedGraphicsValue(tone, 1)).toBe(1);
  });

  it("shows grass quality and draw distance as Low / Medium / High selectors under World Detail", () => {
    for (const key of [INI_GRASS_QUALITY, INI_GRASS_DISTANCE]) {
      const option = findEnhancedGraphicsOption(key)!;
      expect(enhancedGraphicsOptionsForCategory(CATEGORY_WORLD)).toContain(option);
      expect(isSelectorOption(option)).toBe(true);
      expect(option.values).toEqual(["Low", "Medium", "High"]);
      expect(readEnhancedGraphicsValue(ini({ [key]: "0" }), option)).toBe(0);
      expect(readEnhancedGraphicsValue(ini({ [key]: 9 }), option)).toBe(2);
    }
  });

  it("offers 3 / 6 / 9 / Unlimited lights per surface under Lighting, three as in the original", () => {
    const option = findEnhancedGraphicsOption(INI_LIGHT_COUNT)!;
    expect(enhancedGraphicsOptionsForCategory(CATEGORY_LIGHTING)).toContain(option);
    expect(isSelectorOption(option)).toBe(true);
    expect(option.values).toEqual(["3", "6", "9", "Unlimited"]);
    expect(lightCountLimit(ini({}))).toBe(3);
    expect(lightCountLimit(null)).toBe(3);
    expect([3, 6, 9, 0].map((stored) => lightCountLimit(ini({ [INI_LIGHT_COUNT]: stored })))).toEqual([3, 6, 9, Number.POSITIVE_INFINITY]);
    expect(lightCountLimit(ini({ [INI_LIGHT_COUNT]: 5 }))).toBe(3);
    expect([0, 1, 2, 3].map((v) => storedEnhancedGraphicsValue(option, v))).toEqual([3, 6, 9, 0]);
  });

  it("keeps enough lights in the room pool for the Light Count", () => {
    try {
      OdysseyLightSettings.reset();
      OdysseyLightSettings.maxDynamicLights = 4;
      expect(OdysseyLightSettings.poolLimit(20)).toBe(4);
      OdysseyLightSettings.maxLightsPerObject = 9;
      expect(OdysseyLightSettings.poolLimit(20)).toBe(9);
      expect(OdysseyLightSettings.poolLimit(2)).toBe(4);
      OdysseyLightSettings.maxLightsPerObject = Number.POSITIVE_INFINITY;
      expect(OdysseyLightSettings.poolLimit(20)).toBe(20);
    } finally {
      OdysseyLightSettings.reset();
    }
  });

  it("shows On/Off options as checkboxes", () => {
    expect(isSelectorOption(findEnhancedGraphicsOption(INI_BLOOM)!)).toBe(false);
  });

  it("fills every category and leaves the touch HUD to the GUI options", () => {
    ENHANCED_GRAPHICS_CATEGORIES.forEach((_, category) => expect(enhancedGraphicsOptionsForCategory(category).length).toBeGreaterThan(0));
    expect(ENHANCED_GRAPHICS_OPTIONS.some((o) => /touch/i.test(o.key))).toBe(false);
  });

  it("steps a selector, clamping at the ends or wrapping when asked", () => {
    expect(stepOptionValue(0, 1, 3)).toBe(1);
    expect(stepOptionValue(2, 1, 3)).toBe(2);
    expect(stepOptionValue(0, -1, 3)).toBe(0);
    expect(stepOptionValue(2, 1, 3, true)).toBe(0);
    expect(stepOptionValue(0, -1, 3, true)).toBe(2);
    expect(stepOptionValue(0, 1, 0)).toBe(0);
  });

  it("names a preset only when every covered option matches it", () => {
    expect(ENHANCED_GRAPHICS_PRESETS.map((p) => p.name)).toEqual(["Original", "Performance", "Balanced", "High", "Ultra"]);
    expect(matchingPreset((o) => o.defaultValue)).toBe(0);
    for (let i = 0; i < ENHANCED_GRAPHICS_PRESETS.length; i++) {
      const preset = ENHANCED_GRAPHICS_PRESETS[i];
      // Screen effects never decide the preset.
      expect(matchingPreset((o) => preset.values[o.key] ?? 0)).toBe(i);
    }
    const balanced = ENHANCED_GRAPHICS_PRESETS[2].values;
    expect(matchingPreset((o) => (o.key === INI_TONE_MAPPING ? 2 : balanced[o.key] ?? 1))).toBe(-1);
    // Every preset sets every option but the original's screen effects and matters of taste, within range.
    for (const preset of ENHANCED_GRAPHICS_PRESETS) {
      for (const option of ENHANCED_GRAPHICS_OPTIONS) {
        const value = preset.values[option.key];
        if ([INI_CINEMA_GRAIN, INI_FILM_GLOW, INI_CHROMATIC_ABERRATION].includes(option.key) && preset.name === "Original") { expect(value).toBe(0); continue; }
        if (!presetCovers(option)) { expect(value).toBeUndefined(); continue; }
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThan(option.values.length);
      }
    }
    expect(ENHANCED_GRAPHICS_PRESETS[4].values[INI_LIGHT_COUNT]).toBe(3);
    expect(ENHANCED_GRAPHICS_PRESETS[1].values[INI_GRASS_QUALITY]).toBe(1);
  });

  it("strength sliders stop every 5%, start at the chosen look in the middle and belong to an effect that is off", () => {
    for (const [key, effect] of [[INI_DEPTH_OF_FIELD_STRENGTH, INI_DEPTH_OF_FIELD], [INI_CINEMA_GRAIN_STRENGTH, INI_CINEMA_GRAIN], [INI_FILM_GLOW_STRENGTH, INI_FILM_GLOW], [INI_CHROMATIC_ABERRATION_STRENGTH, INI_CHROMATIC_ABERRATION]]) {
      const option = findEnhancedGraphicsOption(key)!;
      expect(option.needs).toBe(effect);
      expect(enhancedGraphicsValue(ini({}), effect)).toBe(0);
      expect(isSelectorOption(option)).toBe(false);
      expect(option.values[option.defaultValue]).toBe("50%");
      expect(option.defaultValue).toBe((option.values.length - 1) / 2);
      expect(effectStrength(ini({}), key)).toBe(1);
      expect([0, 25, "100", 7].map((stored) => effectStrength(ini({ [key]: stored }), key))).toEqual([0, 0.5, 2, 1]);
      const lines = enhancedGraphicsDetails(option, true, false);
      expect(lines).toContain("Default: 50%");
      expect(lines.some((l) => /Original game/.test(l))).toBe(false);
      expect(lines.some((l) => /turn on/.test(l))).toBe(true);
      expect(enhancedGraphicsDetails(option, true, true).some((l) => /turn on/.test(l))).toBe(false);
    }
  });

  it("the film grain leaves the game's own camera noise alone", () => {
    expect(INI_CINEMA_GRAIN).not.toBe(INI_FILM_GRAIN);
    const labels = ENHANCED_GRAPHICS_OPTIONS.map((o) => o.label);
    expect(new Set(labels).size).toBe(labels.length);
    expect(screenEffectSwitches(ini({ [INI_CINEMA_GRAIN]: 0 }), true).filmGrain).toBe(true);
  });

  it("details give the original setting, the cost and any caveat", () => {
    const tex = findEnhancedGraphicsOption(INI_TEXTURE_UPSCALING)!;
    const lines = enhancedGraphicsDetails(tex, true);
    expect(lines[0]).toBe(tex.description);
    expect(lines).toContain("Original game: Off");
    expect(lines).toContain("Performance impact: High");
    expect(lines.some((l) => /textures reload/.test(l))).toBe(true);
    const bloom = findEnhancedGraphicsOption(INI_BLOOM)!;
    expect(enhancedGraphicsDetails(bloom, true).some((l) => /Frame Buffer/.test(l))).toBe(false);
    expect(enhancedGraphicsDetails(bloom, false).some((l) => /Frame Buffer/.test(l))).toBe(true);
    expect(enhancedGraphicsDetails(findEnhancedGraphicsOption(INI_LENS_FLARES)!, false).some((l) => /Frame Buffer/.test(l))).toBe(false);
  });
});

describe("device graphics defaults", () => {
  const ini = (values: Record<string, unknown>) => ({ getProperty: (key: string) => values[key] });

  it("turns TAA on by default on integrated graphics, and leaves a stored choice alone", () => {
    expect(deviceGraphicsDefaults({ integrated: true })).toEqual({ [INI_TEMPORAL_AA]: 1 });
    expect(deviceGraphicsDefaults({ integrated: false })).toEqual({});
    try {
      setDeviceGraphicsDefaults(deviceGraphicsDefaults({ integrated: true }));
      expect(enhancedGraphicsValue(ini({}), INI_TEMPORAL_AA)).toBe(1);
      expect(enhancedGraphicsValue(ini({ [INI_TEMPORAL_AA]: 0 }), INI_TEMPORAL_AA)).toBe(0);
      expect(enhancedGraphicsValue(ini({}), INI_TONE_MAPPING)).toBe(0);
      // The original game's setting (presets, details panel) is unchanged.
      expect(findEnhancedGraphicsOption(INI_TEMPORAL_AA)!.defaultValue).toBe(0);
      setDeviceGraphicsDefaults(deviceGraphicsDefaults({ integrated: false }));
      expect(enhancedGraphicsValue(ini({}), INI_TEMPORAL_AA)).toBe(0);
    } finally {
      setDeviceGraphicsDefaults({});
    }
  });
});
