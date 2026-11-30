/**
 * @jest-environment node
 *
 * The Enhanced Graphics menu lists every graphics feature the original game
 * does not have, each stored in the INI as the index of its value and off
 * (the original look) by default.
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
} from "@engine/render/gpu/enhancedGraphicsOptions";
import { INI_VOLUMETRIC_FOG } from "@engine/render/gpu/volumetricFogOption";
import { INI_ENHANCED_WATER } from "@engine/render/gpu/enhancedWaterOption";
import { INI_TOUCH_HUD, TouchHudMode } from "@engine/games/mobile-hud/touch-hud-mode";

function ini(values: Record<string, unknown>) {
  return { getProperty: (key: string) => values[key] };
}

describe("enhanced graphics options", () => {
  it("default to the original look", () => {
    for (const option of ENHANCED_GRAPHICS_OPTIONS) {
      expect(readEnhancedGraphicsValue(ini({}), option)).toBe(0);
    }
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
    const tone = findEnhancedGraphicsOption(INI_TONE_MAPPING)!;
    expect(enhancedGraphicsChecks(tone).map((c) => [c.label, c.value])).toEqual([["Tone Mapping: Neutral", 1], ["Tone Mapping: Filmic", 2]]);
  });

  it("ticks one mode at a time and unticking the ticked mode turns the option off", () => {
    const [neutral, filmic] = enhancedGraphicsChecks(findEnhancedGraphicsOption(INI_TONE_MAPPING)!);
    expect(toggleEnhancedGraphicsCheck(0, filmic, true)).toBe(2);
    expect(toggleEnhancedGraphicsCheck(2, neutral, true)).toBe(1);
    expect(toggleEnhancedGraphicsCheck(1, neutral, false)).toBe(0);
    expect(toggleEnhancedGraphicsCheck(2, neutral, false)).toBe(2);
  });

  it("lists the touch HUD under Display, reading and writing the setting it already had", () => {
    const touch = findEnhancedGraphicsOption(INI_TOUCH_HUD)!;
    expect(enhancedGraphicsOptionsForTab(2)).toContain(touch);
    expect(enhancedGraphicsChecks(touch).map((c) => c.label)).toEqual(["Touch HUD: Touch Screens", "Touch HUD: Always"]);
    expect(readEnhancedGraphicsValue(ini({}), touch)).toBe(0);
    expect(readEnhancedGraphicsValue(ini({ [INI_TOUCH_HUD]: TouchHudMode.Off }), touch)).toBe(0);
    expect(readEnhancedGraphicsValue(ini({ [INI_TOUCH_HUD]: String(TouchHudMode.Auto) }), touch)).toBe(1);
    expect(readEnhancedGraphicsValue(ini({ [INI_TOUCH_HUD]: TouchHudMode.On }), touch)).toBe(2);
    expect(readEnhancedGraphicsValue(ini({ [INI_TOUCH_HUD]: 7 }), touch)).toBe(0);
    expect([0, 1, 2].map((v) => storedEnhancedGraphicsValue(touch, v))).toEqual([TouchHudMode.Off, TouchHudMode.Auto, TouchHudMode.On]);
    expect(storedEnhancedGraphicsValue(findEnhancedGraphicsOption(INI_TONE_MAPPING)!, 2)).toBe(2);
  });
});
