import { DEFAULT_VOLUMETRIC_FOG, INI_VOLUMETRIC_FOG } from "@engine/render/gpu/volumetricFogOption";
import { DEFAULT_ENHANCED_WATER, INI_ENHANCED_WATER, INI_WATER_FOAM, INI_WATER_REFRACTION, INI_WATER_RIPPLES } from "@engine/render/gpu/enhancedWaterOption";

/**
 * The graphics features the original game does not have, listed in the
 * Enhanced Graphics menu, plus a switch for each of the original's screen
 * effects. Each is stored in the INI as the index of its chosen value (or its
 * `stored` entry); every one defaults to the original look, but for the
 * minigame side bars.
 */
export interface EnhancedGraphicsOption {
  /** INI key, `Graphics Options.<name>`. */
  key: string;
  /** The row's text in the menu. */
  label: string;
  /** Full name for the details panel, when the row's label is shortened. */
  name?: string;
  description: string;
  /** Index into ENHANCED_GRAPHICS_CATEGORIES. */
  category: number;
  /** Value labels; the stored value is the index. */
  values: readonly string[];
  defaultValue: number;
  /** The original game's setting, when the default is not the original look. */
  originalValue?: number;
  /** The INI value for each of `values`, when it is not the index. */
  stored?: readonly number[];
  /** How much the option's highest setting costs in frame time or loading. */
  cost: EnhancedGraphicsCost;
  /** Changing it reloads every texture behind the load screen, so it applies on OK only. */
  reloadsTextures?: boolean;
  /** Shown as a slider, `values` being its stops: how strong the effect of the option `needs` names is. */
  slider?: boolean;
  /** Key of the option that has to be on for this one to do anything: greyed out until it is. */
  needs?: string;
  /** A matter of taste rather than quality: presets leave it alone, but for Original, which turns it off. */
  taste?: boolean;
  /** Draws only while the advanced options' Frame Buffer Effects is on. */
  needsFrameBuffer?: boolean;
  /**
   * The videoeffects.2da columns the option switches: it is listed only when
   * the game has a video effect that sets one of them (K1 has no fury, nor
   * the clairvoyance warp).
   */
  videoEffectColumns?: readonly string[];
}

export type EnhancedGraphicsCost = 'Low' | 'Medium' | 'High';

export interface INIReader {
  getProperty(key: string): unknown;
}

/** The menu's categories, in order. */
export const ENHANCED_GRAPHICS_CATEGORIES = [
  'Lighting & Shadows',
  'Reflections & Water',
  'Image',
  'AI Upscaling',
  'World Detail',
  'Screen Effects',
] as const;

export const CATEGORY_LIGHTING = 0;
export const CATEGORY_REFLECTIONS = 1;
export const CATEGORY_IMAGE = 2;
export const CATEGORY_UPSCALING = 3;
export const CATEGORY_WORLD = 4;
/** The original game's screen effects: a matter of taste, so presets leave them alone. */
export const CATEGORY_SCREEN_EFFECTS = 5;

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
/** Windows mirror the scene: 0 off, 1 the nearest window, 2 every window in view (up to three). */
export const INI_GLASS_REFLECTIONS = 'Graphics Options.Glass Reflections';
/**
 * How water reflections fill the gaps under level meshes made to be seen
 * from one side: 0 off (the sky shows through), 1 two-sided, 2 shadow fill.
 */
export const INI_REFLECTION_UNDERSIDES = 'Graphics Options.Reflection Undersides';
/** The Reflection Undersides values, by stored index. */
export const REFLECTION_UNDERSIDE_MODES = ['off', 'two-sided', 'fill'] as const;
export const INI_TONE_MAPPING = 'Graphics Options.Tone Mapping';
export const INI_AUTO_EXPOSURE = 'Graphics Options.Auto Exposure';
export const INI_TEMPORAL_AA = 'Graphics Options.Temporal Anti-Aliasing';
/** Soft backgrounds in the game's own cutscenes and conversations (see cutsceneDepthOfField.ts). */
export const INI_DEPTH_OF_FIELD = 'Graphics Options.Depth of Field';
export const INI_DEPTH_OF_FIELD_STRENGTH = 'Graphics Options.Depth of Field Strength';
/** The grain of 35mm film over the whole picture, in play and in cutscenes (see GpuFilmGrain.ts). */
export const INI_CINEMA_GRAIN = 'Graphics Options.Cinema Film Grain';
export const INI_CINEMA_GRAIN_STRENGTH = 'Graphics Options.Cinema Film Grain Strength';
/** The glow of film around bright things, in play and in cutscenes (see GpuFilmGlow.ts). */
export const INI_FILM_GLOW = 'Graphics Options.Film Glow';
export const INI_FILM_GLOW_STRENGTH = 'Graphics Options.Film Glow Strength';
/** The colour fringes of a lens toward the edges of the picture (see GpuChromaticAberration.ts). */
export const INI_CHROMATIC_ABERRATION = 'Graphics Options.Chromatic Aberration';
export const INI_CHROMATIC_ABERRATION_STRENGTH = 'Graphics Options.Chromatic Aberration Strength';
/** The original game's screen effects, each on by default; all but lens flares still need Frame Buffer Effects. */
export const INI_BLOOM = 'Graphics Options.Bloom';
export const INI_SPEED_BLUR = 'Graphics Options.Speed Blur';
export const INI_FORCE_DISTORTION = 'Graphics Options.Force Distortion';
/** The game's own scan noise (videoeffects.2da), not the film grain of INI_CINEMA_GRAIN. */
export const INI_FILM_GRAIN = 'Graphics Options.Film Grain';
export const INI_COLOR_TINT = 'Graphics Options.Color Tint';
export const INI_VISION_WARP = 'Graphics Options.Vision Warp';
export const INI_FURY_OVERLAY = 'Graphics Options.Fury Overlay';
export const INI_LENS_FLARES = 'Graphics Options.Lens Flares';
/** Black bars that keep swoop races and turret fights at 4:3 on wide screens. On by default; the original games have none. */
export const INI_MINIGAME_SIDE_BARS = 'Graphics Options.Minigame Side Bars';
/** The graphics options' Grass box (the original game's). */
export const INI_GRASS = 'Graphics Options.Grass';
/** Grass detail levels for weaker GPUs (see grassDetail.ts). */
export const INI_GRASS_QUALITY = 'Graphics Options.Grass Quality';
export const INI_GRASS_DISTANCE = 'Graphics Options.Grass Draw Distance';
export const INI_ENHANCED_GRASS = 'Graphics Options.Enhanced Grass';
/**
 * TSL areas and models name dirt overlays, but the game never draws them.
 * Set this to 1 in the INI to see them from the next area on; no menu shows it.
 */
export const INI_DIRT = 'Graphics Options.Dirt Overlays';

/** The stops of a strength slider, in percent (stored as such). The middle is the look we chose; the end is twice that. */
export const STRENGTH_STOPS: readonly number[] = Array.from({ length: 21 }, (_, i) => i * 5);
const STRENGTH_LABELS: readonly string[] = STRENGTH_STOPS.map((stop) => `${stop}%`);
export const DEFAULT_STRENGTH = 50;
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
    category: CATEGORY_LIGHTING,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'Medium',
  },
  {
    key: INI_LIGHT_COUNT,
    label: 'Light Count',
    description: 'How many lights can shine on each character, object and surface at once. The original game allows three, so with more lights nearby some are left out. Higher settings let more of them through, for richer lighting at some cost to speed.',
    category: CATEGORY_LIGHTING,
    values: ['3', '6', '9', 'Unlimited'],
    defaultValue: 0,
    stored: [3, 6, 9, 0],
    cost: 'Medium',
  },
  {
    key: INI_CONTACT_SHADOWS,
    label: 'Contact Shadows',
    description: 'Short, sharp shadows where objects touch the ground or each other, cast toward the sun outdoors and from above indoors, filling in detail the shadow maps are too coarse for.',
    category: CATEGORY_LIGHTING,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'Low',
  },
  {
    key: INI_VOLUMETRIC_FOG,
    label: 'Volumetric Fog',
    description: 'Fog that catches the light: sun shafts through shadows, glow around lights and slowly drifting density. When off, areas use the standard fog.',
    category: CATEGORY_LIGHTING,
    values: OFF_ON,
    defaultValue: DEFAULT_VOLUMETRIC_FOG,
    cost: 'High',
  },
  {
    key: INI_SCREEN_SPACE_REFLECTIONS,
    label: 'Screen Reflections',
    name: 'Screen Space Reflections',
    description: 'Shiny floors and metal reflect what is actually around them, wherever it is on screen. Where it is not, they fall back to their original reflection.',
    category: CATEGORY_REFLECTIONS,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'High',
  },
  {
    key: INI_REFLECTION_PROBES,
    label: 'Room Reflections',
    description: 'Shiny surfaces reflect the room they are in, captured once when the room loads, instead of a generic reflection. With Screen Space Reflections on, this fills in what the screen cannot show.',
    category: CATEGORY_REFLECTIONS,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'Low',
  },
  {
    key: INI_WATER_REFLECTIONS,
    label: 'Water Reflections',
    description: 'Water mirrors the scene above it, characters included, rippling with the waves, instead of a generic reflection.',
    category: CATEGORY_REFLECTIONS,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'High',
  },
  {
    key: INI_GLASS_REFLECTIONS,
    label: 'Glass Reflections',
    description: 'Windows and other flat glass mirror the scene in front of them, characters included, instead of a generic reflection. Nearest mirrors the closest window in view; All mirrors up to three, each drawing the scene once more.',
    category: CATEGORY_REFLECTIONS,
    values: ['Off', 'Nearest', 'All'],
    defaultValue: 0,
    cost: 'High',
  },
  {
    key: INI_REFLECTION_UNDERSIDES,
    label: 'Undersides',
    name: 'Reflection Undersides',
    description: 'Much of the scenery was only built to be seen from above, so in water reflections the sky can show through where its undersides should be, such as under walkways at the edge of the water. Two-Sided draws those surfaces from both sides. Shadow shades the gaps as dark undersides, which looks more natural. Has an effect only while Water Reflections is on.',
    category: CATEGORY_REFLECTIONS,
    values: ['Off', 'Two-Sided', 'Shadow'],
    defaultValue: 0,
    cost: 'Low',
  },
  {
    key: INI_ENHANCED_WATER,
    label: 'Enhanced Water',
    description: 'Water with rolling waves, sun glints, reflections that strengthen at low angles, clearer shallows and foam along the shore. When off, water looks as it does in the original game.',
    category: CATEGORY_REFLECTIONS,
    values: OFF_ON,
    defaultValue: DEFAULT_ENHANCED_WATER,
    cost: 'Low',
  },
  {
    key: INI_WATER_REFRACTION,
    label: 'Refraction',
    name: 'Water Refraction',
    description: 'The ground and anything else under the water bends with the waves, and deeper water takes on its colour, absorbing red light first. Has an effect only while Enhanced Water is on.',
    category: CATEGORY_REFLECTIONS,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'Medium',
  },
  {
    key: INI_WATER_FOAM,
    label: 'Foam',
    name: 'Shoreline Foam',
    description: 'Lines of foam lap in towards the shore and gather in a ragged line where the water meets the land or anything standing in it, and characters wading leave wakes. Has an effect only while Enhanced Water is on.',
    category: CATEGORY_REFLECTIONS,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'Low',
  },
  {
    key: INI_WATER_RIPPLES,
    label: 'Ripples',
    name: 'Water Ripples',
    description: 'Rings spread across the water from characters standing or walking in it, and now and then on still water nearby, like drips or fish rising. Has an effect only while Enhanced Water is on.',
    category: CATEGORY_REFLECTIONS,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'Low',
  },
  {
    key: INI_TONE_MAPPING,
    label: 'Tone Mapping',
    description: 'How over-bright light (bloom, explosions, glowing effects) is brought back to the screen. Neutral only softens the brightest highlights; Filmic gives a cinematic curve with richer contrast. None clips them as the original game does.',
    category: CATEGORY_IMAGE,
    values: ['None', 'Neutral', 'Filmic'],
    defaultValue: 0,
    cost: 'Low',
  },
  {
    key: INI_AUTO_EXPOSURE,
    label: 'Auto Exposure',
    description: 'The camera adjusts to the light like an eye: dark interiors brighten a little after you step in, and bright exteriors settle down, within limits so dark places stay dark.',
    category: CATEGORY_IMAGE,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'Low',
  },
  {
    key: INI_TEMPORAL_AA,
    label: 'Temporal Anti-Aliasing',
    description: 'Smooths jagged edges and shimmering detail by blending each frame with the ones before it. Fast motion can leave a faint trail.',
    category: CATEGORY_IMAGE,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'Low',
  },
  {
    key: INI_DEPTH_OF_FIELD,
    label: 'Depth of Field',
    description: 'Cutscenes and conversations focus like a film camera: whoever is speaking stays sharp while what is far behind or close in front goes soft. Wide views stay sharp, and normal play is unchanged.',
    category: CATEGORY_IMAGE,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'Low',
  },
  {
    key: INI_DEPTH_OF_FIELD_STRENGTH,
    label: 'Blur Level',
    name: 'Depth of Field Strength',
    description: 'How soft Depth of Field makes what is out of focus. The middle is the recommended look, and the far right is twice as soft.',
    category: CATEGORY_IMAGE,
    values: STRENGTH_LABELS,
    stored: STRENGTH_STOPS,
    defaultValue: STRENGTH_STOPS.indexOf(DEFAULT_STRENGTH),
    cost: 'Low',
    slider: true,
    needs: INI_DEPTH_OF_FIELD,
  },
  {
    key: INI_CINEMA_GRAIN,
    label: 'Film Grain',
    description: 'The fine, shifting grain of the film stock the original trilogy was shot on, over the whole picture in play and in cutscenes. Menus and text stay clean.',
    category: CATEGORY_IMAGE,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'Low',
    taste: true,
  },
  {
    key: INI_CINEMA_GRAIN_STRENGTH,
    label: 'Grain Level',
    name: 'Film Grain Strength',
    description: 'How much Film Grain shows. The middle is the recommended look, and the far right is twice as strong.',
    category: CATEGORY_IMAGE,
    values: STRENGTH_LABELS,
    stored: STRENGTH_STOPS,
    defaultValue: STRENGTH_STOPS.indexOf(DEFAULT_STRENGTH),
    cost: 'Low',
    slider: true,
    needs: INI_CINEMA_GRAIN,
  },
  {
    key: INI_FILM_GLOW,
    label: 'Film Glow',
    description: 'The warm halo and soft mist that 1970s film and lens filters gave lightsabers, lamps and other bright things, in play and in cutscenes. Menus and text stay clean.',
    category: CATEGORY_IMAGE,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'Low',
    taste: true,
  },
  {
    key: INI_FILM_GLOW_STRENGTH,
    label: 'Glow Level',
    name: 'Film Glow Strength',
    description: 'How strong Film Glow is. The middle is the recommended look, and the far right is twice as strong.',
    category: CATEGORY_IMAGE,
    values: STRENGTH_LABELS,
    stored: STRENGTH_STOPS,
    defaultValue: STRENGTH_STOPS.indexOf(DEFAULT_STRENGTH),
    cost: 'Low',
    slider: true,
    needs: INI_FILM_GLOW,
  },
  {
    key: INI_CHROMATIC_ABERRATION,
    label: 'Chromatic Aberration',
    description: 'The thin red and blue fringes that old camera lenses left on edges toward the sides of the picture, in play and in cutscenes. The middle of the picture, menus and text stay clean.',
    category: CATEGORY_IMAGE,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'Low',
    taste: true,
  },
  {
    key: INI_CHROMATIC_ABERRATION_STRENGTH,
    label: 'Fringe Level',
    name: 'Chromatic Aberration Strength',
    description: 'How wide the fringes of Chromatic Aberration are. The middle is the recommended look, and the far right is twice as wide.',
    category: CATEGORY_IMAGE,
    values: STRENGTH_LABELS,
    stored: STRENGTH_STOPS,
    defaultValue: STRENGTH_STOPS.indexOf(DEFAULT_STRENGTH),
    cost: 'Low',
    slider: true,
    needs: INI_CHROMATIC_ABERRATION,
  },
  {
    key: INI_TEXTURE_UPSCALING,
    label: 'Textures',
    name: 'AI Texture Upscaling',
    description: 'Doubles the resolution of world textures with a neural network as they load, for sharper surfaces up close. Fast suits any graphics card; Quality uses a larger network and makes areas slower to load. Uses more video memory.',
    category: CATEGORY_UPSCALING,
    values: ['Off', 'Fast', 'Quality'],
    defaultValue: 0,
    cost: 'High',
    reloadsTextures: true,
  },
  {
    key: INI_MOVIE_UPSCALING,
    label: 'Movies',
    name: 'AI Movie Upscaling',
    description: 'Doubles the resolution of each frame of the cutscene movies with a neural network as they play, for sharper, cleaner pictures on large screens. Fast suits any graphics card; Quality uses a larger network that needs a stronger one.',
    category: CATEGORY_UPSCALING,
    values: ['Off', 'Fast', 'Quality'],
    defaultValue: 0,
    cost: 'High',
  },
  {
    key: INI_ENHANCED_GRASS,
    label: 'Enhanced Grass',
    description: 'Thick clumps of grass that reach far into the distance, darker at the roots, with taller, shorter and drier patches, that never quite stand still and part around whoever walks through. Off grows the grass of the original game.',
    category: CATEGORY_WORLD,
    values: OFF_ON,
    defaultValue: 0,
    cost: 'Medium',
  },
  {
    key: INI_GRASS_QUALITY,
    needs: INI_ENHANCED_GRASS,
    label: 'Grass Quality',
    description: 'How much grass grows and how it is drawn. High is the full look. Medium and Low thin the clumps out and trim faint blade edges, for smoother play on weaker graphics cards.',
    category: CATEGORY_WORLD,
    values: LOW_MEDIUM_HIGH,
    defaultValue: 2,
    cost: 'Medium',
  },
  {
    key: INI_GRASS_DISTANCE,
    needs: INI_ENHANCED_GRASS,
    label: 'Grass Range',
    name: 'Grass Draw Distance',
    description: 'How far away grass is drawn. Lower settings thin grass out and end it closer to you, for smoother play on weaker graphics cards in open areas.',
    category: CATEGORY_WORLD,
    values: LOW_MEDIUM_HIGH,
    defaultValue: 2,
    cost: 'Medium',
  },
  {
    key: INI_BLOOM,
    label: 'Bloom',
    description: 'The soft glow that bright lights, lightsabers and shiny surfaces spill onto what is around them.',
    category: CATEGORY_SCREEN_EFFECTS,
    values: OFF_ON,
    defaultValue: 1,
    cost: 'Low',
    needsFrameBuffer: true,
  },
  {
    key: INI_SPEED_BLUR,
    label: 'Speed Blur',
    description: 'The blur and streaking while Force Speed is active and during swoop races.',
    category: CATEGORY_SCREEN_EFFECTS,
    values: OFF_ON,
    defaultValue: 1,
    cost: 'Low',
    needsFrameBuffer: true,
  },
  {
    key: INI_FORCE_DISTORTION,
    label: 'Force Distortion',
    description: 'The rippling of the air around Force powers such as Force Push and Force Wave.',
    category: CATEGORY_SCREEN_EFFECTS,
    values: OFF_ON,
    defaultValue: 1,
    cost: 'Low',
    needsFrameBuffer: true,
  },
  {
    key: INI_FILM_GRAIN,
    label: 'Camera Noise',
    description: 'The scrolling noise over the screen in some cutscenes and while viewing through security cameras.',
    category: CATEGORY_SCREEN_EFFECTS,
    values: OFF_ON,
    defaultValue: 1,
    cost: 'Low',
    needsFrameBuffer: true,
    videoEffectColumns: ['enablescannoise'],
  },
  {
    key: INI_COLOR_TINT,
    label: 'Color Tint',
    description: 'The colour wash and desaturation some cutscenes, visions and camera views put over the screen.',
    category: CATEGORY_SCREEN_EFFECTS,
    values: OFF_ON,
    defaultValue: 1,
    cost: 'Low',
    needsFrameBuffer: true,
    videoEffectColumns: ['enablesaturation'],
  },
  {
    key: INI_VISION_WARP,
    label: 'Vision Warp',
    description: 'The drifting pattern and wavering of the screen in Force visions, dreams and Force Sight.',
    category: CATEGORY_SCREEN_EFFECTS,
    values: OFF_ON,
    defaultValue: 1,
    cost: 'Low',
    needsFrameBuffer: true,
    videoEffectColumns: ['enableclairvoyance', 'enableclairvoyancefull'],
  },
  {
    key: INI_FURY_OVERLAY,
    label: 'Fury Overlay',
    description: 'The red, pulsing overlay while Fury is active.',
    category: CATEGORY_SCREEN_EFFECTS,
    values: OFF_ON,
    defaultValue: 1,
    cost: 'Low',
    needsFrameBuffer: true,
    videoEffectColumns: ['enablefury'],
  },
  {
    key: INI_LENS_FLARES,
    label: 'Lens Flares',
    description: 'The flares across the screen when looking toward the sun and other bright lights outdoors.',
    category: CATEGORY_SCREEN_EFFECTS,
    values: OFF_ON,
    defaultValue: 1,
    cost: 'Low',
  },
  {
    key: INI_MINIGAME_SIDE_BARS,
    label: 'Minigame Bars',
    name: 'Minigame Side Bars',
    description: 'Black bars at the sides keep swoop races and turret fights in the 4:3 picture their dashboards and gun sights were made for. Off fills the whole screen.',
    category: CATEGORY_SCREEN_EFFECTS,
    values: OFF_ON,
    defaultValue: 1,
    originalValue: 0,
    cost: 'Low',
  },
];

/**
 * An original-game on/off INI switch: on unless it is set to 0 or false
 * (unset is on, as the game ships).
 */
export function iniSwitch(ini: INIReader | null | undefined, key: string, unset = true): boolean {
  const raw = ini?.getProperty(key);
  if (raw === undefined || raw === null || raw === '') return unset;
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

export function screenEffectSwitches(ini: INIReader | null | undefined, frameBuffer: boolean): ScreenEffectSwitches {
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

/**
 * Values an unset option reads as on this graphics card, in place of its
 * defaultValue (which stays the original game's setting for presets and the
 * details panel).
 */
const deviceDefaults = new Map<string, number>();

/** Replace the per-device defaults (empty restores every option's defaultValue). */
export function setDeviceGraphicsDefaults(values: Readonly<Record<string, number>>): void {
  deviceDefaults.clear();
  for (const [key, value] of Object.entries(values)) deviceDefaults.set(key, value);
}

/**
 * Defaults for a graphics card: on integrated graphics TAA smooths edges in
 * place of MSAA (whose own default is off), which costs a few times less there.
 */
export function deviceGraphicsDefaults(caps: { integrated: boolean }): Record<string, number> {
  return caps.integrated ? { [INI_TEMPORAL_AA]: 1 } : {};
}

/** What the option reads as when the INI does not set it. */
export function unsetEnhancedGraphicsValue(option: EnhancedGraphicsOption): number {
  return deviceDefaults.get(option.key) ?? option.defaultValue;
}

/** The option's stored value, clamped to its values; the default when unset or unreadable. */
export function readEnhancedGraphicsValue(ini: INIReader | null | undefined, option: EnhancedGraphicsOption): number {
  const raw = ini?.getProperty(option.key);
  if (raw === undefined || raw === null || raw === '') return unsetEnhancedGraphicsValue(option);
  if (option.stored) {
    const index = option.stored.indexOf(Number(raw));
    return index < 0 ? unsetEnhancedGraphicsValue(option) : index;
  }
  if (typeof raw === 'string' && raw.toLowerCase() === 'false') return 0;
  if (typeof raw === 'string' && raw.toLowerCase() === 'true') return Math.min(1, option.values.length - 1);
  const value = Math.floor(Number(raw));
  if (!Number.isFinite(value)) return unsetEnhancedGraphicsValue(option);
  return Math.max(0, Math.min(option.values.length - 1, value));
}

/** What to write to the INI for the option's value. */
export function storedEnhancedGraphicsValue(option: EnhancedGraphicsOption, value: number): number {
  return option.stored?.[value] ?? value;
}

/** The Light Count option's per-surface light limit (Infinity for Unlimited). */
export function lightCountLimit(ini: INIReader | null | undefined): number {
  return LIGHT_COUNT_LIMITS[enhancedGraphicsValue(ini, INI_LIGHT_COUNT)] ?? LIGHT_COUNT_LIMITS[0];
}

/** The value of the option stored under `key` (0 for a key no option has). */
export function enhancedGraphicsValue(ini: INIReader | null | undefined, key: string): number {
  const option = findEnhancedGraphicsOption(key);
  return option ? readEnhancedGraphicsValue(ini, option) : 0;
}


/** How strong an effect is by its strength slider: 0 is none, 1 the look we chose, 2 the most. */
export function effectStrength(ini: INIReader | null | undefined, key: string): number {
  return (STRENGTH_STOPS[enhancedGraphicsValue(ini, key)] ?? DEFAULT_STRENGTH) / DEFAULT_STRENGTH;
}

/** The options listed under a category, in menu order. */
export function enhancedGraphicsOptionsForCategory(category: number): EnhancedGraphicsOption[] {
  return ENHANCED_GRAPHICS_OPTIONS.filter((option) => option.category === category);
}

/** A row with more than two values is a selector (or a slider); an Off/On row is a checkbox. */
export function isSelectorOption(option: EnhancedGraphicsOption): boolean {
  return option.values.length > 2 && !option.slider;
}

/** Step a value by `by`, clamping at the ends, or wrapping round when `wrap`. */
export function stepOptionValue(value: number, by: number, count: number, wrap = false): number {
  if (count <= 0) return 0;
  const next = value + by;
  if (wrap) return ((next % count) + count) % count;
  return Math.max(0, Math.min(count - 1, next));
}

export interface EnhancedGraphicsPreset {
  name: string;
  description: string;
  /** Option key to value index. Options a preset leaves out keep their value. */
  values: Readonly<Record<string, number>>;
}

/** The options every preset sets: all but the original's screen effects and what is a matter of taste. */
export function presetCovers(option: EnhancedGraphicsOption): boolean {
  return option.category !== CATEGORY_SCREEN_EFFECTS && !option.taste && !option.slider;
}

function presetValues(pick: (option: EnhancedGraphicsOption) => number): Record<string, number> {
  const values: Record<string, number> = {};
  for (const option of ENHANCED_GRAPHICS_OPTIONS) {
    if (presetCovers(option)) values[option.key] = pick(option);
  }
  return values;
}

const allOn = (option: EnhancedGraphicsOption) => option.values.length - 1;

export const ENHANCED_GRAPHICS_PRESETS: readonly EnhancedGraphicsPreset[] = [
  {
    name: 'Original',
    description: 'The game as it originally looked: every enhanced feature off.',
    values: { ...presetValues((option) => option.defaultValue), [INI_CINEMA_GRAIN]: 0, [INI_FILM_GLOW]: 0, [INI_CHROMATIC_ABERRATION]: 0 },
  },
  {
    name: 'Performance',
    description: 'Every enhanced feature off and grass thinned, for the smoothest play on weaker graphics cards.',
    values: {
      ...presetValues(() => 0),
      [INI_GRASS_QUALITY]: 1,
      [INI_GRASS_DISTANCE]: 1,
    },
  },
  {
    name: 'Balanced',
    description: 'The features that add the most for the least: ambient occlusion, more lights, contact shadows, room reflections, enhanced water, tone mapping and anti-aliasing.',
    values: {
      ...presetValues(() => 0),
      [INI_AMBIENT_OCCLUSION]: 1,
      [INI_LIGHT_COUNT]: 1,
      [INI_CONTACT_SHADOWS]: 1,
      [INI_REFLECTION_PROBES]: 1,
      [INI_ENHANCED_WATER]: 1,
      [INI_TONE_MAPPING]: 1,
      [INI_TEMPORAL_AA]: 1,
      [INI_GRASS_QUALITY]: 2,
      [INI_GRASS_DISTANCE]: 2,
      [INI_ENHANCED_GRASS]: 1,
    },
  },
  {
    name: 'High',
    description: 'Every lighting, reflection and image feature on, with fast AI upscaling.',
    values: {
      ...presetValues(allOn),
      [INI_LIGHT_COUNT]: 2,
      [INI_TEXTURE_UPSCALING]: 1,
      [INI_MOVIE_UPSCALING]: 1,
    },
  },
  {
    name: 'Ultra',
    description: 'Everything at its highest: unlimited lights and quality AI upscaling. Needs a strong graphics card.',
    values: presetValues(allOn),
  },
];

/** The index of the preset every covered option matches, or -1 (Custom). */
export function matchingPreset(valueOf: (option: EnhancedGraphicsOption) => number): number {
  return ENHANCED_GRAPHICS_PRESETS.findIndex((preset) =>
    ENHANCED_GRAPHICS_OPTIONS.every((option) => {
      const value = preset.values[option.key];
      return value === undefined || valueOf(option) === value;
    }),
  );
}

/** The detail lines for an option: what it does, the original's setting, its cost and any caveats. */
export function enhancedGraphicsDetails(option: EnhancedGraphicsOption, frameBufferOn: boolean, needsOn = true): string[] {
  const lines = [option.description, ''];
  // The original has no such effect, so nothing to say about how strong it was.
  if (option.slider) lines.push(`Default: ${option.values[option.defaultValue]}`);
  else lines.push(`Original game: ${option.values[option.originalValue ?? option.defaultValue]}`, `Performance impact: ${option.cost}`);
  if (option.needs && !needsOn) lines.push(`Unavailable: turn on ${findEnhancedGraphicsOption(option.needs)?.label} first.`);
  if (option.reloadsTextures) lines.push('Applies on OK: textures reload behind a load screen.');
  if (option.needsFrameBuffer && !frameBufferOn) {
    lines.push('Unavailable: turn on Frame Buffer Effects in Advanced Graphics.');
  }
  return lines;
}
