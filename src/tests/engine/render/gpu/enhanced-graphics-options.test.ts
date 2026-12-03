/**
 * @jest-environment node
 *
 * The Enhanced Graphics menu lists every graphics feature the original game
 * does not have, each stored in the INI as the index of its value and off
 * (the original look) by default, and a switch for each of the original's
 * screen effects, on by default.
 */
import { describe, expect, it } from "@jest/globals";
import {
  ENHANCED_GRAPHICS_OPTIONS,
  ENHANCED_GRAPHICS_TABS,
  enhancedGraphicsChecks,
  enhancedGraphicsOptionsForTab,
  toggleEnhancedGraphicsCheck,
  enhancedGraphicsValue,
  readEnhancedGraphicsValue,
  INI_TONE_MAPPING,
  findEnhancedGraphicsOption,
  storedEnhancedGraphicsValue,
  EFFECTS_TAB,
  INI_BLOOM,
  INI_FILM_GRAIN,
  INI_GRASS,
  INI_LENS_FLARES,
  iniSwitch,
  screenEffectSwitches,
  tabWindowOffset,
  stepTab,
  enhancedGraphicsOptionAvailable,
  INI_COLOR_TINT,
  INI_FURY_OVERLAY,
  INI_VISION_WARP,
  INI_GRASS_QUALITY,
  INI_GRASS_DISTANCE,
  sliderLevel,
  sliderPosition,
  INI_LIGHT_COUNT,
  lightCountLimit,
} from "@engine/render/gpu/enhancedGraphicsOptions";
import { OdysseyLightSettings } from "@engine/render/OdysseyLightSettings";
import { GRASS_DETAIL_HIGH, grassDetail } from "@engine/render/gpu/grassDetail";
import { INI_VOLUMETRIC_FOG } from "@engine/render/gpu/volumetricFogOption";
import { INI_ENHANCED_WATER } from "@engine/render/gpu/enhancedWaterOption";
import { INI_TOUCH_HUD, TouchHudMode } from "@engine/games/mobile-hud/touch-hud-mode";

function ini(values: Record<string, unknown>) {
  return { getProperty: (key: string) => values[key] };
}

describe("enhanced graphics options", () => {
  it("default to the original look: new features off, the original's screen effects on, grass at High", () => {
    const grassLevels = [INI_GRASS_QUALITY, INI_GRASS_DISTANCE];
    for (const option of ENHANCED_GRAPHICS_OPTIONS) {
      const original = grassLevels.includes(option.key) ? 2 : option.tab === EFFECTS_TAB ? 1 : 0;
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

  it("scroll the menu's three tab slots just far enough to show the open tab", () => {
    const count = ENHANCED_GRAPHICS_TABS.length;
    expect(count).toBeGreaterThan(3);
    expect(tabWindowOffset(0, 0, count, 3)).toBe(0);
    expect(tabWindowOffset(2, 0, count, 3)).toBe(0);
    expect(tabWindowOffset(3, 0, count, 3)).toBe(1);
    // Back one stays put while the tab is still in view.
    expect(tabWindowOffset(2, 1, count, 3)).toBe(1);
    expect(tabWindowOffset(0, 1, count, 3)).toBe(0);
    // Never scrolled past the last tab, nor at all when every tab fits.
    expect(tabWindowOffset(3, 5, count, 3)).toBe(count - 3);
    expect(tabWindowOffset(2, 1, 3, 3)).toBe(0);
  });

  it("steps through the tabs without wrapping past the first or last", () => {
    const count = ENHANCED_GRAPHICS_TABS.length;
    expect(stepTab(0, 1, count)).toBe(1);
    expect(stepTab(1, -1, count)).toBe(0);
    expect(stepTab(0, -1, count)).toBe(0);
    expect(stepTab(count - 1, 1, count)).toBe(count - 1);
    expect(stepTab(0, 1, 1)).toBe(0);
  });

  it("fill every tab", () => {
    ENHANCED_GRAPHICS_TABS.forEach((_, tab) => expect(enhancedGraphicsOptionsForTab(tab).length).toBeGreaterThan(0));
  });

  it("have unique keys, a tab and at least two values", () => {
    const keys = new Set(ENHANCED_GRAPHICS_OPTIONS.map((option) => option.key));
    expect(keys.size).toBe(ENHANCED_GRAPHICS_OPTIONS.length);
    for (const option of ENHANCED_GRAPHICS_OPTIONS) {
      expect(/^(Graphics|Game) Options\./.test(option.key)).toBe(true);
      expect(option.tab).toBeGreaterThanOrEqual(0);
      expect(option.tab).toBeLessThan(ENHANCED_GRAPHICS_TABS.length);
      expect(option.values.length).toBeGreaterThanOrEqual(2);
      expect(option.description.length).toBeGreaterThan(0);
    }
  });

  it("keep the existing volumetric fog and water settings", () => {
    expect(enhancedGraphicsValue(ini({ [INI_VOLUMETRIC_FOG]: "1" }), INI_VOLUMETRIC_FOG)).toBe(1);
    expect(enhancedGraphicsValue(ini({ [INI_ENHANCED_WATER]: 1 }), INI_ENHANCED_WATER)).toBe(1);
    expect(enhancedGraphicsOptionsForTab(0).map((o) => o.key)).toContain(INI_VOLUMETRIC_FOG);
    expect(enhancedGraphicsOptionsForTab(1).map((o) => o.key)).toContain(INI_ENHANCED_WATER);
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

  it("shows an On/Off option as one checkbox and a mode option as a box per mode", () => {
    for (const option of ENHANCED_GRAPHICS_OPTIONS.filter((o) => o.values.length === 2)) {
      expect(enhancedGraphicsChecks(option)).toEqual([{ option, value: 1, label: option.label }]);
    }
    const modes = { key: "Graphics Options.Test", label: "Test", description: "", tab: 0, values: ["Off", "A", "B"], defaultValue: 0 };
    expect(enhancedGraphicsChecks(modes).map((c) => [c.label, c.value])).toEqual([["Test: A", 1], ["Test: B", 2]]);
  });

  it("ticks one mode at a time and unticking the ticked mode turns the option off", () => {
    const modes = { key: "Graphics Options.Test", label: "Test", description: "", tab: 0, values: ["Off", "A", "B"], defaultValue: 0 };
    const [a, b] = enhancedGraphicsChecks(modes);
    expect(toggleEnhancedGraphicsCheck(0, b, true)).toBe(2);
    expect(toggleEnhancedGraphicsCheck(2, a, true)).toBe(1);
    expect(toggleEnhancedGraphicsCheck(1, a, false)).toBe(0);
    expect(toggleEnhancedGraphicsCheck(2, a, false)).toBe(2);
  });

  it("shows tone mapping as a None / Neutral / Filmic slider, stored as before", () => {
    const tone = findEnhancedGraphicsOption(INI_TONE_MAPPING)!;
    expect(tone.slider).toBe(true);
    expect(tone.values).toEqual(["None", "Neutral", "Filmic"]);
    expect(enhancedGraphicsChecks(tone)).toEqual([]);
    expect(readEnhancedGraphicsValue(ini({}), tone)).toBe(0);
    expect(readEnhancedGraphicsValue(ini({ [INI_TONE_MAPPING]: 2 }), tone)).toBe(2);
    expect(storedEnhancedGraphicsValue(tone, 1)).toBe(1);
  });

  it("shows grass quality and draw distance as Low / Medium / High sliders, not boxes", () => {
    for (const key of [INI_GRASS_QUALITY, INI_GRASS_DISTANCE]) {
      const option = findEnhancedGraphicsOption(key)!;
      expect(enhancedGraphicsOptionsForTab(2)).toContain(option);
      expect(option.slider).toBe(true);
      expect(option.values).toEqual(["Low", "Medium", "High"]);
      expect(enhancedGraphicsChecks(option)).toEqual([]);
      expect(readEnhancedGraphicsValue(ini({ [key]: "0" }), option)).toBe(0);
      expect(readEnhancedGraphicsValue(ini({ [key]: 9 }), option)).toBe(2);
    }
  });

  it("offers 3 / 6 / 9 / Unlimited lights per surface under Lighting, three as in the original", () => {
    const option = findEnhancedGraphicsOption(INI_LIGHT_COUNT)!;
    expect(enhancedGraphicsOptionsForTab(0)).toContain(option);
    expect(option.slider).toBe(true);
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

  it("snaps a slider's thumb to the nearest stop and places each stop", () => {
    expect([0, 0.2, 0.26, 0.5, 0.74, 0.8, 1].map((p) => sliderLevel(p, 3))).toEqual([0, 0, 1, 1, 1, 2, 2]);
    expect([-1, 2, Number.NaN].map((p) => sliderLevel(p, 3))).toEqual([0, 2, 0]);
    expect([0, 1, 2].map((l) => sliderPosition(l, 3))).toEqual([0, 0.5, 1]);
    for (let l = 0; l < 3; l++) expect(sliderLevel(sliderPosition(l, 3), 3)).toBe(l);
    expect(sliderLevel(0.7, 1)).toBe(0);
  });

  it("lists the touch HUD under Display, reading and writing the setting it already had", () => {
    const touch = findEnhancedGraphicsOption(INI_TOUCH_HUD)!;
    expect(enhancedGraphicsOptionsForTab(2)).toContain(touch);
    expect(enhancedGraphicsChecks(touch).map((c) => c.label)).toEqual(["Touch HUD"]);
    expect(readEnhancedGraphicsValue(ini({}), touch)).toBe(0);
    expect(readEnhancedGraphicsValue(ini({ [INI_TOUCH_HUD]: TouchHudMode.Off }), touch)).toBe(0);
    expect(readEnhancedGraphicsValue(ini({ [INI_TOUCH_HUD]: String(TouchHudMode.On) }), touch)).toBe(1);
    expect(readEnhancedGraphicsValue(ini({ [INI_TOUCH_HUD]: TouchHudMode.Auto }), touch)).toBe(0);
    expect(readEnhancedGraphicsValue(ini({ [INI_TOUCH_HUD]: 7 }), touch)).toBe(0);
    expect([0, 1].map((v) => storedEnhancedGraphicsValue(touch, v))).toEqual([TouchHudMode.Off, TouchHudMode.On]);
    expect(storedEnhancedGraphicsValue(findEnhancedGraphicsOption(INI_TONE_MAPPING)!, 2)).toBe(2);
  });
});
