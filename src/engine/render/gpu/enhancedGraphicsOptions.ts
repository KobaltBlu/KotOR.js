import { DEFAULT_VOLUMETRIC_FOG, INI_VOLUMETRIC_FOG } from "@engine/render/gpu/volumetricFogOption";
import { DEFAULT_ENHANCED_WATER, INI_ENHANCED_WATER } from "@engine/render/gpu/enhancedWaterOption";
import { INI_TOUCH_HUD, TouchHudMode } from "@engine/games/mobile-hud/touch-hud-mode";

/**
 * The graphics features the original game does not have, listed in the
 * Enhanced Graphics menu, plus the touch HUD and a switch for each of the
 * original's screen effects. Each is stored in the INI as the index of its
 * chosen value (or its `stored` entry); every one defaults to the original
 * look.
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
  /** Shown as a slider with a stop per value (a level such as Low / Medium / High) instead of checkboxes. */
  slider?: boolean;
  /**
   * The videoeffects.2da columns the option switches: it is listed only when
   * the game has a video effect that sets one of them (K1 has no fury, nor
   * the clairvoyance warp).
   */
  videoEffectColumns?: readonly string[];
}

export interface IniReader {
  getProperty(key: string): unknown;
}

export const ENHANCED_GRAPHICS_TABS = ['Lighting', 'Reflections', 'Display', 'Effects'] as const;

/** The tab of the original game's screen effects. */
export const EFFECTS_TAB = 3;

/**
 * Which tab the first of `slots` tab buttons shows, so that `selected` is in
 * view: the window moves only as far as it must, and never past the last tab.
 */
export function tabWindowOffset(selected: number, offset: number, count: number, slots: number): number {
  const last = Math.max(0, count - slots);
  let next = Math.min(Math.max(offset, 0), last);
  if (selected < next) next = selected;
  else if (selected >= next + slots) next = selected - slots + 1;
  return Math.min(Math.max(next, 0), last);
}

/** The tab `by` steps from `tab`, stopping at the first and last (no wrap). */
export function stepTab(tab: number, by: number, count: number): number {
  return Math.min(Math.max(tab + by, 0), Math.max(0, count - 1));
}

export const OFF_ON = ['Off', 'On'] as const;

export const INI_AMBIENT_OCCLUSION = 'Graphics Options.Ambient Occlusion';
/** How many lights each surface shades with: 3 (the original), 6, 9 or 0 for every light in reach. */
export const INI_LIGHT_COUNT = 'Graphics Options.Light Count';
/** The per-surface light limit for each Light Count value (the INI stores 0 for Unlimited). */
export const LIGHT_COUNT_LIMITS = [3, 6, 9, Number.POSITIVE_INFINITY] as const;
export const INI_CONTACT_SHADOWS = 'Graphics Options.Contact Shadows';
export const INI_SCREEN_SPACE_REFLECTIONS = 'Graphics Options.Screen Space Reflections';
export const INI_REFLECTION_PROBES = 'Graphics Options.Reflection Probes';
export const INI_WATER_REFLECTIONS = 'Graphics Options.Water Reflections';
export const INI_TONE_MAPPING = 'Graphics Options.Tone Mapping';
export const INI_AUTO_EXPOSURE = 'Graphics Options.Auto Exposure';
export const INI_TEMPORAL_AA = 'Graphics Options.Temporal Anti-Aliasing';
/** The original game's screen effects, each on by default; all still need Frame Buffer Effects. */
export const INI_BLOOM = 'Graphics Options.Bloom';
export const INI_SPEED_BLUR = 'Graphics Options.Speed Blur';
export const INI_FORCE_DISTORTION = 'Graphics Options.Force Distortion';
export const INI_FILM_GRAIN = 'Graphics Options.Film Grain';
export const INI_COLOR_TINT = 'Graphics Options.Color Tint';
export const INI_VISION_WARP = 'Graphics Options.Vision Warp';
export const INI_FURY_OVERLAY = 'Graphics Options.Fury Overlay';
export const INI_LENS_FLARES = 'Graphics Options.Lens Flares';
/** The graphics options' Grass box (the original game's). */
export const INI_GRASS = 'Graphics Options.Grass';
/** Grass detail levels for weaker GPUs (see grassDetail.ts). */
export const INI_GRASS_QUALITY = 'Graphics Options.Grass Quality';
export const INI_GRASS_DISTANCE = 'Graphics Options.Grass Draw Distance';
export const LOW_MEDIUM_HIGH = ['Low', 'Medium', 'High'] as const;
/** Doubles world textures with a neural upscaler as they load (see GpuTextureUpscaler). */
export const INI_TEXTURE_UPSCALING = 'Graphics Options.AI Texture Upscaling';
/** Doubles each movie frame with the same networks as it plays (see GpuMovie). */
export const INI_MOVIE_UPSCALING = 'Graphics Options.AI Movie Upscaling';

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
    key: INI_LIGHT_COUNT,
    label: 'Light Count',
    description: 'How many lights can shine on each character, object and surface at once. The original game allows three, so with more lights nearby some are left out. Higher settings let more of them through, for richer lighting at some cost to speed.',
    tab: 0,
    values: ['3', '6', '9', 'Unlimited'],
    defaultValue: 0,
    stored: [3, 6, 9, 0],
    slider: true,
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
    description: 'How over-bright light (bloom, explosions, glowing effects) is brought back to the screen. Neutral only softens the brightest highlights; Filmic gives a cinematic curve with richer contrast. None clips them as the original game does.',
    tab: 2,
    values: ['None', 'Neutral', 'Filmic'],
    defaultValue: 0,
    slider: true,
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
    key: INI_TEXTURE_UPSCALING,
    label: 'AI Texture Upscaling',
    description: 'Doubles the resolution of world textures with a neural network as they load, for sharper surfaces up close. Fast suits any graphics card; Quality uses a larger network and makes areas slower to load. Uses more video memory. Changing it reloads the textures.',
    tab: 2,
    values: ['Off', 'Fast', 'Quality'],
    defaultValue: 0,
    slider: true,
  },
  {
    key: INI_MOVIE_UPSCALING,
    label: 'AI Movie Upscaling',
    description: 'Doubles the resolution of each frame of the cutscene movies with a neural network as they play, for sharper, cleaner pictures on large screens. Fast suits any graphics card; Quality uses a larger network that needs a stronger one.',
    tab: 2,
    values: ['Off', 'Fast', 'Quality'],
    defaultValue: 0,
    slider: true,
  },
  {
    key: INI_GRASS_QUALITY,
    label: 'Grass Quality',
    description: 'How much grass grows and how it is drawn. High is the full look. Medium and Low thin the clumps out and draw each blade card only where it has grass, for smoother play on weaker graphics cards.',
    tab: 2,
    values: LOW_MEDIUM_HIGH,
    defaultValue: 2,
    slider: true,
  },
  {
    key: INI_GRASS_DISTANCE,
    label: 'Grass Draw Distance',
    description: 'How far away grass is drawn. Lower settings thin grass out and end it closer to you, for smoother play on weaker graphics cards in open areas.',
    tab: 2,
    values: LOW_MEDIUM_HIGH,
    defaultValue: 2,
    slider: true,
  },
  {
    key: INI_TOUCH_HUD,
    label: 'Touch HUD',
    description: 'Large on-screen buttons for playing with a touch screen. When off, the original HUD is used.',
    tab: 2,
    values: OFF_ON,
    defaultValue: 0,
    stored: [TouchHudMode.Off, TouchHudMode.On],
  },
  {
    key: INI_BLOOM,
    label: 'Bloom',
    description: 'The soft glow that bright lights, lightsabers and shiny surfaces spill onto what is around them.',
    tab: EFFECTS_TAB,
    values: OFF_ON,
    defaultValue: 1,
  },
  {
    key: INI_SPEED_BLUR,
    label: 'Speed Blur',
    description: 'The blur and streaking while Force Speed is active and during swoop races.',
    tab: EFFECTS_TAB,
    values: OFF_ON,
    defaultValue: 1,
  },
  {
    key: INI_FORCE_DISTORTION,
    label: 'Force Distortion',
    description: 'The rippling of the air around Force powers such as Force Push and Force Wave.',
    tab: EFFECTS_TAB,
    values: OFF_ON,
    defaultValue: 1,
  },
  {
    key: INI_FILM_GRAIN,
    label: 'Film Grain',
    description: 'The scrolling noise over the screen in some cutscenes and while viewing through security cameras.',
    tab: EFFECTS_TAB,
    values: OFF_ON,
    defaultValue: 1,
    videoEffectColumns: ['enablescannoise'],
  },
  {
    key: INI_COLOR_TINT,
    label: 'Color Tint',
    description: 'The colour wash and desaturation some cutscenes, visions and camera views put over the screen.',
    tab: EFFECTS_TAB,
    values: OFF_ON,
    defaultValue: 1,
    videoEffectColumns: ['enablesaturation'],
  },
  {
    key: INI_VISION_WARP,
    label: 'Vision Warp',
    description: 'The wavering of the screen during Force visions and dreams.',
    tab: EFFECTS_TAB,
    values: OFF_ON,
    defaultValue: 1,
    videoEffectColumns: ['enableclairvoyance', 'enableclairvoyancefull'],
  },
  {
    key: INI_FURY_OVERLAY,
    label: 'Fury Overlay',
    description: 'The red, pulsing overlay while Fury is active.',
    tab: EFFECTS_TAB,
    values: OFF_ON,
    defaultValue: 1,
    videoEffectColumns: ['enablefury'],
  },
  {
    key: INI_LENS_FLARES,
    label: 'Lens Flares',
    description: 'The flares across the screen when looking toward the sun and other bright lights outdoors.',
    tab: EFFECTS_TAB,
    values: OFF_ON,
    defaultValue: 1,
  },
];

/**
 * An original-game on/off INI switch: on unless it is set to 0 or false
 * (unset is on, as the game ships).
 */
export function iniSwitch(ini: IniReader | null | undefined, key: string): boolean {
  const raw = ini?.getProperty(key);
  if (raw === undefined || raw === null || raw === '') return true;
  const text = String(raw).toLowerCase();
  return text !== '0' && text !== 'false';
}

/**
 * Which of the original game's screen effects draw: each needs Frame Buffer
 * Effects (`frameBuffer`, the advanced options' switch) and its own box.
 */
export interface ScreenEffectSwitches {
  bloom: boolean;
  speedBlur: boolean;
  forceDistortion: boolean;
  filmGrain: boolean;
  colorTint: boolean;
  visionWarp: boolean;
  furyOverlay: boolean;
  lensFlares: boolean;
}

export function screenEffectSwitches(ini: IniReader | null | undefined, frameBuffer: boolean): ScreenEffectSwitches {
  const on = (key: string) => frameBuffer && enhancedGraphicsValue(ini, key) > 0;
  return {
    bloom: on(INI_BLOOM),
    speedBlur: on(INI_SPEED_BLUR),
    forceDistortion: on(INI_FORCE_DISTORTION),
    filmGrain: on(INI_FILM_GRAIN),
    colorTint: on(INI_COLOR_TINT),
    visionWarp: on(INI_VISION_WARP),
    furyOverlay: on(INI_FURY_OVERLAY),
    // Lens flares draw with or without frame buffer effects.
    lensFlares: enhancedGraphicsValue(ini, INI_LENS_FLARES) > 0,
  };
}

/** A videoeffects.2da row, by column (values as the 2DA holds them). */
export type VideoEffectRow = Readonly<Record<string, unknown>>;

/**
 * Whether the option does anything in the current game: one that switches
 * video effect stages needs a videoeffects.2da row setting one of them.
 */
export function enhancedGraphicsOptionAvailable(option: EnhancedGraphicsOption, videoEffects: readonly VideoEffectRow[]): boolean {
  const columns = option.videoEffectColumns;
  if (!columns?.length) return true;
  return videoEffects.some((row) => columns.some((column) => !!parseFloat(String(row[column] ?? ''))));
}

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

/** The Light Count option's per-surface light limit (Infinity for Unlimited). */
export function lightCountLimit(ini: IniReader | null | undefined): number {
  return LIGHT_COUNT_LIMITS[enhancedGraphicsValue(ini, INI_LIGHT_COUNT)] ?? LIGHT_COUNT_LIMITS[0];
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
  if (option.slider) return [];
  if (option.values.length <= 2) return [{ option, value: 1, label: option.label }];
  return option.values.slice(1).map((name, i) => ({ option, value: i + 1, label: `${option.label}: ${name}` }));
}

/** The option's value after its box `check` is ticked or unticked. */
export function toggleEnhancedGraphicsCheck(current: number, check: EnhancedGraphicsCheck, on: boolean): number {
  if (on) return check.value;
  return current === check.value ? 0 : current;
}

/** The value of a slider with `count` stops at a thumb position (0..1): the nearest stop. */
export function sliderLevel(position: number, count: number): number {
  if (count <= 1) return 0;
  const p = Number.isFinite(position) ? Math.min(1, Math.max(0, position)) : 0;
  return Math.round(p * (count - 1));
}

/** The thumb position (0..1) of a slider stop. */
export function sliderPosition(level: number, count: number): number {
  return count > 1 ? Math.min(1, Math.max(0, level / (count - 1))) : 0;
}
