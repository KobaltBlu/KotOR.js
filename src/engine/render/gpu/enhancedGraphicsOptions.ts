import { DEFAULT_VOLUMETRIC_FOG, INI_VOLUMETRIC_FOG } from "@engine/render/gpu/volumetricFogOption";
import { DEFAULT_ENHANCED_WATER, INI_ENHANCED_WATER } from "@engine/render/gpu/enhancedWaterOption";
import { INI_TOUCH_HUD, TouchHudMode } from "@engine/games/mobile-hud/touch-hud-mode";

/**
 * The graphics features the original game does not have, listed in the
 * Enhanced Graphics menu, plus the touch HUD. Each is stored in the INI as
 * the index of its chosen value (or its `stored` entry); every one defaults
 * to the original look.
 */
export interface EnhancedGraphicsOption {
  /** INI key, `Graphics Options.<name>` or `Game Options.<name>`. */
  key: string;
  label: string;
  description: string;
  /** Index into ENHANCED_GRAPHICS_TABS. */
  tab: number;
  /** Value labels; the stored value is the index. */
  values: readonly string[];
  defaultValue: number;
  /** The INI value for each of `values`, when it is not the index. */
  stored?: readonly number[];
}

export interface IniReader {
  getProperty(key: string): unknown;
}

export const ENHANCED_GRAPHICS_TABS = ['Lighting', 'Reflections', 'Display'] as const;

export const OFF_ON = ['Off', 'On'] as const;

export const INI_AMBIENT_OCCLUSION = 'Graphics Options.Ambient Occlusion';
export const INI_CONTACT_SHADOWS = 'Graphics Options.Contact Shadows';
export const INI_SCREEN_SPACE_REFLECTIONS = 'Graphics Options.Screen Space Reflections';
export const INI_REFLECTION_PROBES = 'Graphics Options.Reflection Probes';
export const INI_WATER_REFLECTIONS = 'Graphics Options.Water Reflections';
export const INI_TONE_MAPPING = 'Graphics Options.Tone Mapping';
export const INI_AUTO_EXPOSURE = 'Graphics Options.Auto Exposure';
export const INI_TEMPORAL_AA = 'Graphics Options.Temporal Anti-Aliasing';

export const ENHANCED_GRAPHICS_OPTIONS: EnhancedGraphicsOption[] = [
  {
    key: INI_AMBIENT_OCCLUSION,
    label: 'Ambient Occlusion',
    description: 'Soft shading where surfaces meet: corners, creases, under furniture and around the feet of characters. When off, only the original lighting shades the scene.',
    tab: 0,
    values: OFF_ON,
    defaultValue: 0,
  },
  {
    key: INI_CONTACT_SHADOWS,
    label: 'Contact Shadows',
    description: 'Short, sharp shadows where objects touch the ground or each other, cast toward the sun outdoors and from above indoors, filling in detail the shadow maps are too coarse for.',
    tab: 0,
    values: OFF_ON,
    defaultValue: 0,
  },
  {
    key: INI_VOLUMETRIC_FOG,
    label: 'Volumetric Fog',
    description: 'Fog that catches the light: sun shafts through shadows, glow around lights and slowly drifting density. When off, areas use the standard fog.',
    tab: 0,
    values: OFF_ON,
    defaultValue: DEFAULT_VOLUMETRIC_FOG,
  },
  {
    key: INI_SCREEN_SPACE_REFLECTIONS,
    label: 'Screen Space Reflections',
    description: 'Shiny floors and metal reflect what is actually around them, wherever it is on screen. Where it is not, they fall back to their original reflection.',
    tab: 1,
    values: OFF_ON,
    defaultValue: 0,
  },
  {
    key: INI_REFLECTION_PROBES,
    label: 'Room Reflections',
    description: 'Shiny surfaces reflect the room they are in, captured once when the room loads, instead of a generic reflection. With Screen Space Reflections on, this fills in what the screen cannot show.',
    tab: 1,
    values: OFF_ON,
    defaultValue: 0,
  },
  {
    key: INI_WATER_REFLECTIONS,
    label: 'Water Reflections',
    description: 'Water mirrors the scene above it, characters included, rippling with the waves, instead of a generic reflection.',
    tab: 1,
    values: OFF_ON,
    defaultValue: 0,
  },
  {
    key: INI_ENHANCED_WATER,
    label: 'Enhanced Water',
    description: 'Water with rolling waves, sun glints, reflections that strengthen at low angles, clearer shallows and foam along the shore. When off, water looks as it does in the original game.',
    tab: 1,
    values: OFF_ON,
    defaultValue: DEFAULT_ENHANCED_WATER,
  },
  {
    key: INI_TONE_MAPPING,
    label: 'Tone Mapping',
    description: 'How over-bright light (bloom, explosions, glowing effects) is brought back to the screen. Neutral only softens the brightest highlights; Filmic gives a cinematic curve with richer contrast. Off clips them as the original game does.',
    tab: 2,
    values: ['Off', 'Neutral', 'Filmic'],
    defaultValue: 0,
  },
  {
    key: INI_AUTO_EXPOSURE,
    label: 'Auto Exposure',
    description: 'The camera adjusts to the light like an eye: dark interiors brighten a little after you step in, and bright exteriors settle down, within limits so dark places stay dark.',
    tab: 2,
    values: OFF_ON,
    defaultValue: 0,
  },
  {
    key: INI_TEMPORAL_AA,
    label: 'Temporal Anti-Aliasing',
    description: 'Smooths jagged edges and shimmering detail by blending each frame with the ones before it. Fast motion can leave a faint trail.',
    tab: 2,
    values: OFF_ON,
    defaultValue: 0,
  },
  {
    key: INI_TOUCH_HUD,
    label: 'Touch HUD',
    description: 'Large on-screen buttons for playing with a touch screen. Touch Screens shows them only on devices whose main pointer is a finger; Always shows them everywhere. When off, the original HUD is used.',
    tab: 2,
    values: ['Off', 'Touch Screens', 'Always'],
    defaultValue: 0,
    stored: [TouchHudMode.Off, TouchHudMode.Auto, TouchHudMode.On],
  },
];

export function findEnhancedGraphicsOption(key: string): EnhancedGraphicsOption | undefined {
  return ENHANCED_GRAPHICS_OPTIONS.find((option) => option.key === key);
}

/** The option's stored value, clamped to its values; the default when unset or unreadable. */
export function readEnhancedGraphicsValue(ini: IniReader | null | undefined, option: EnhancedGraphicsOption): number {
  const raw = ini?.getProperty(option.key);
  if (raw === undefined || raw === null || raw === '') return option.defaultValue;
  if (option.stored) {
    const index = option.stored.indexOf(Number(raw));
    return index < 0 ? option.defaultValue : index;
  }
  if (typeof raw === 'string' && raw.toLowerCase() === 'false') return 0;
  if (typeof raw === 'string' && raw.toLowerCase() === 'true') return Math.min(1, option.values.length - 1);
  const value = Math.floor(Number(raw));
  if (!Number.isFinite(value)) return option.defaultValue;
  return Math.max(0, Math.min(option.values.length - 1, value));
}

/** What to write to the INI for the option's value. */
export function storedEnhancedGraphicsValue(option: EnhancedGraphicsOption, value: number): number {
  return option.stored?.[value] ?? value;
}

/** The value of the option stored under `key` (0 for a key no option has). */
export function enhancedGraphicsValue(ini: IniReader | null | undefined, key: string): number {
  const option = findEnhancedGraphicsOption(key);
  return option ? readEnhancedGraphicsValue(ini, option) : 0;
}

export function enhancedGraphicsOptionsForTab(tab: number): EnhancedGraphicsOption[] {
  return ENHANCED_GRAPHICS_OPTIONS.filter((option) => option.tab === tab);
}

/**
 * One checkbox of the Enhanced Graphics menu: an On/Off option is one box;
 * an option with more modes gets a box per mode past Off, ticking one of
 * which unticks the others.
 */
export interface EnhancedGraphicsCheck {
  option: EnhancedGraphicsOption;
  /** The option value this box stands for. */
  value: number;
  label: string;
}

export function enhancedGraphicsChecks(option: EnhancedGraphicsOption): EnhancedGraphicsCheck[] {
  if (option.values.length <= 2) return [{ option, value: 1, label: option.label }];
  return option.values.slice(1).map((name, i) => ({ option, value: i + 1, label: `${option.label}: ${name}` }));
}

/** The option's value after its box `check` is ticked or unticked. */
export function toggleEnhancedGraphicsCheck(current: number, check: EnhancedGraphicsCheck, on: boolean): number {
  if (on) return check.value;
  return current === check.value ? 0 : current;
}
