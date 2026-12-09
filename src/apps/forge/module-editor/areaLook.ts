/**
 * An area's look as the game draws it: scene ambient, the sun's (or the
 * moon's) ambient and diffuse colour, and distance fog, from the ARE.
 *
 * ARE colours are 0x00BBGGRR words.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file areaLook.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export type AreaLookMode = 'editor' | 'day' | 'night';

export interface Rgb { r: number; g: number; b: number }

export interface AreaLook {
  clearColor: Rgb;
  /** Scene ambient plus the sun's (moon's) ambient. */
  ambient: Rgb;
  /** The sun's (moon's) diffuse colour. */
  sun: Rgb;
  /** Toward the sun, as the game places it. */
  sunDirection: { x: number; y: number; z: number };
  fog: { enabled: boolean; color: Rgb; near: number; far: number };
}

/** The ARE fields the look reads. */
export interface AreaLookFields {
  dynamicAmbientColor: number;
  sunAmbientColor: number;
  sunDiffuseColor: number;
  sunFogColor: number;
  sunFogOn: boolean;
  sunFogNear: number;
  sunFogFar: number;
  moonAmbientColor: number;
  moonDiffuseColor: number;
  moonFogColor: number;
  moonFogOn: boolean;
  moonFogNear: number;
  moonFogFar: number;
  isNight: boolean;
}

/** The game's sun direction: high, from +X +Y. */
const SUN_DIRECTION = (() => {
  const x = 4000, y = 4500, z = 7000;
  const length = Math.hypot(x, y, z);
  return { x: x / length, y: y / length, z: z / length };
})();

/** A 0x00BBGGRR colour as 0–1 channels. */
export function areColor(value: number): Rgb {
  const c = (Number(value) || 0) >>> 0;
  return { r: (c & 0xff) / 255, g: ((c >> 8) & 0xff) / 255, b: ((c >> 16) & 0xff) / 255 };
}

/** The area's look by day or by night. */
export function areaLook(area: AreaLookFields, night: boolean): AreaLook {
  const dyn = areColor(area.dynamicAmbientColor);
  const ambient = areColor(night ? area.moonAmbientColor : area.sunAmbientColor);
  const fogColor = areColor(night ? area.moonFogColor : area.sunFogColor);
  return {
    // The game clears to the fog colour.
    clearColor: fogColor,
    ambient: { r: dyn.r + ambient.r, g: dyn.g + ambient.g, b: dyn.b + ambient.b },
    sun: areColor(night ? area.moonDiffuseColor : area.sunDiffuseColor),
    sunDirection: SUN_DIRECTION,
    fog: {
      enabled: !!(night ? area.moonFogOn : area.sunFogOn),
      color: fogColor,
      near: Number(night ? area.moonFogNear : area.sunFogNear) || 0,
      far: Number(night ? area.moonFogFar : area.sunFogFar) || 0,
    },
  };
}

/** Which look a mode shows: the editor's own lighting, or the area's by day or night. */
export function areaLookFor(area: AreaLookFields | undefined, mode: AreaLookMode): AreaLook | null {
  if(!area || mode === 'editor') return null;
  return areaLook(area, mode === 'night');
}
