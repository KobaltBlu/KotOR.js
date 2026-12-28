import {
  INI_AMBIENT_OCCLUSION, INI_AUTO_EXPOSURE, INI_BLOOM, INI_CONTACT_SHADOWS, INI_GRASS, INI_GRASS_DISTANCE,
  INI_GRASS_QUALITY, INI_LENS_FLARES, INI_LIGHT_COUNT, INI_REFLECTION_PROBES, INI_SCREEN_SPACE_REFLECTIONS, INI_TEMPORAL_AA,
  INI_CINEMA_GRAIN, INI_FILM_GLOW, INI_CHROMATIC_ABERRATION, INI_TONE_MAPPING, INI_WATER_REFLECTIONS, INI_REFLECTION_UNDERSIDES, INI_GLASS_REFLECTIONS,
} from "@engine/render/gpu/enhancedGraphicsOptions";
import { INI_VOLUMETRIC_FOG } from "@engine/render/gpu/volumetricFogOption";
import { INI_ENHANCED_WATER, INI_WATER_FOAM, INI_WATER_REFRACTION, INI_WATER_RIPPLES } from "@engine/render/gpu/enhancedWaterOption";

/**
 * Graphics settings a track switches on for its takes. The renderer reads
 * these INI values every frame, so they apply at once and are put back when
 * the take ends; nothing is written to the INI file.
 *
 * @file graphicsOverrides.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/**
 * Track `graphics` names and the INI keys they set. Values are what the INI
 * stores: 0 = off, 1 = on, tone mapping and glass reflections 0–2, and light count 3, 6, 9 or 0 for
 * every light in reach.
 */
export const GRAPHICS_KEYS = {
  ambientOcclusion: INI_AMBIENT_OCCLUSION,
  lightCount: INI_LIGHT_COUNT,
  contactShadows: INI_CONTACT_SHADOWS,
  volumetricFog: INI_VOLUMETRIC_FOG,
  screenSpaceReflections: INI_SCREEN_SPACE_REFLECTIONS,
  roomReflections: INI_REFLECTION_PROBES,
  waterReflections: INI_WATER_REFLECTIONS,
  reflectionUndersides: INI_REFLECTION_UNDERSIDES,
  glassReflections: INI_GLASS_REFLECTIONS,
  enhancedWater: INI_ENHANCED_WATER,
  waterRefraction: INI_WATER_REFRACTION,
  waterRipples: INI_WATER_RIPPLES,
  waterFoam: INI_WATER_FOAM,
  toneMapping: INI_TONE_MAPPING,
  autoExposure: INI_AUTO_EXPOSURE,
  temporalAA: INI_TEMPORAL_AA,
  filmGrain: INI_CINEMA_GRAIN,
  filmGlow: INI_FILM_GLOW,
  chromaticAberration: INI_CHROMATIC_ABERRATION,
  bloom: INI_BLOOM,
  lensFlares: INI_LENS_FLARES,
  grass: INI_GRASS,
  grassQuality: INI_GRASS_QUALITY,
  grassDistance: INI_GRASS_DISTANCE,
} as const;

export type GraphicsName = keyof typeof GRAPHICS_KEYS;
export type GraphicsOverrides = Partial<Record<GraphicsName, number>>;

/**
 * Every enhanced feature on, at its best setting (Filmic tone mapping, high grass, every light).
 * Film grain, film glow and chromatic aberration are a matter of taste, so they stay as the player has them.
 */
export const ALL_ENHANCED: Readonly<GraphicsOverrides> = Object.freeze({
  ambientOcclusion: 1,
  lightCount: 0,
  contactShadows: 1,
  volumetricFog: 1,
  screenSpaceReflections: 1,
  roomReflections: 1,
  waterReflections: 1,
  reflectionUndersides: 2,
  glassReflections: 2,
  enhancedWater: 1,
  waterRefraction: 1,
  waterRipples: 1,
  waterFoam: 1,
  toneMapping: 2,
  autoExposure: 0,
  temporalAA: 1,
  bloom: 1,
  lensFlares: 1,
  grass: 1,
  grassQuality: 2,
  grassDistance: 2,
});

/**
 * The original game's look, for the "before" half of a before/after: every
 * enhanced feature off, while the original's own effects (bloom, lens flares,
 * grass) stay as the original game draws them.
 */
export const ORIGINAL_GRAPHICS: Readonly<GraphicsOverrides> = Object.freeze({
  ambientOcclusion: 0,
  lightCount: 3,
  contactShadows: 0,
  volumetricFog: 0,
  screenSpaceReflections: 0,
  roomReflections: 0,
  waterReflections: 0,
  reflectionUndersides: 0,
  glassReflections: 0,
  enhancedWater: 0,
  waterRefraction: 0,
  waterRipples: 0,
  waterFoam: 0,
  toneMapping: 0,
  autoExposure: 0,
  temporalAA: 0,
  filmGrain: 0,
  filmGlow: 0,
  chromaticAberration: 0,
  bloom: 1,
  lensFlares: 1,
  grass: 1,
  grassQuality: 2,
  grassDistance: 2,
});

export function isGraphicsName(name: string): name is GraphicsName {
  return Object.prototype.hasOwnProperty.call(GRAPHICS_KEYS, name);
}

export interface INIStore {
  getProperty(key: string): unknown;
  setProperty(key: string, value: unknown): void;
  deleteProperty?(key: string): void;
}

/** What the INI held before `apply`, for `restore`. */
export type GraphicsSnapshot = Array<[string, unknown]>;

/** Set the overrides on `ini` and return what they replaced. */
export function applyGraphics(ini: INIStore, overrides: GraphicsOverrides | undefined): GraphicsSnapshot {
  const snapshot: GraphicsSnapshot = [];
  if (!overrides) return snapshot;
  for (const [name, value] of Object.entries(overrides)) {
    if (!isGraphicsName(name) || typeof value !== 'number') continue;
    const key = GRAPHICS_KEYS[name];
    snapshot.push([key, ini.getProperty(key)]);
    ini.setProperty(key, value);
  }
  return snapshot;
}

/** Put back what `applyGraphics` replaced (latest first, so a key set twice ends at its first value). */
export function restoreGraphics(ini: INIStore, snapshot: GraphicsSnapshot): void {
  for (let i = snapshot.length - 1; i >= 0; i--) {
    const [key, value] = snapshot[i];
    if (value === undefined && ini.deleteProperty) ini.deleteProperty(key);
    else ini.setProperty(key, value);
  }
}
