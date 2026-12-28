import { sequenceDuration, type EffectsTrack, type FilterClip, type MachinimaSequence, type Vec3Tuple } from "@engine/machinima/MachinimaSequence";
import { clipWeight } from "@engine/machinima/clips";

/**
 * Picture filters: a named look, its sliders, and one of the game's own
 * screen effects, all scaled by one strength. A sequence has a filter
 * throughout, and filter clips change it while they last. The filter at a time
 * comes from the time alone, so scrubbing shows what a take will.
 *
 * @file filters.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** The sliders. Zero always means untouched. */
export const FILTER_CONTROLS = {
  exposure: { label: 'Exposure', min: -2, max: 2, hint: 'Stops brighter or darker' },
  contrast: { label: 'Contrast', min: -1, max: 1, hint: 'Flatter or punchier' },
  saturation: { label: 'Saturation', min: -1, max: 1, hint: 'Black and white to vivid' },
  temperature: { label: 'Temperature', min: -1, max: 1, hint: 'Cool blue to warm orange' },
  tint: { label: 'Tint', min: -1, max: 1, hint: 'Green to magenta' },
  colorize: { label: 'Colour wash', min: 0, max: 1, hint: 'Paint the picture in one colour' },
  fade: { label: 'Faded blacks', min: 0, max: 1, hint: 'Lift the shadows, like old film' },
  vignette: { label: 'Vignette', min: 0, max: 1, hint: 'Darken the corners' },
  grain: { label: 'Grain', min: 0, max: 1, hint: 'Moving film grain' },
  blur: { label: 'Blur', min: 0, max: 1, hint: 'Soften the whole picture' },
  sharpen: { label: 'Sharpen', min: 0, max: 1, hint: 'Crisper edges' },
  scanlines: { label: 'Scan lines', min: 0, max: 1, hint: 'Lines of an old screen or a hologram' },
  halation: { label: 'Halation', min: 0, max: 1, hint: 'A red-orange rim around bright things, from light bouncing inside the film' },
  diffusion: { label: 'Diffusion', min: 0, max: 1, hint: 'A soft mist around bright things, like a filter on the lens' },
  fringe: { label: 'Colour fringe', min: 0, max: 1, hint: 'Split the colours toward the edges, like a cheap lens' },
} as const;

export type FilterControl = keyof typeof FILTER_CONTROLS;
export const FILTER_CONTROL_NAMES = Object.keys(FILTER_CONTROLS) as FilterControl[];

export type FilterAdjust = Partial<Record<FilterControl, number>> & {
  /** The colour of `colorize`, 0 to 1 each. */
  color?: Vec3Tuple;
};

export interface PictureFilter {
  /** A look from FILTER_PRESETS. */
  preset?: FilterPresetId;
  /** One of the game's own screen effects (see gameEffects.ts). */
  effect?: string;
  /** How much of it all shows, 0 to 1 (default 1). */
  amount?: number;
  /** Sliders moved from where the preset puts them. */
  adjust?: FilterAdjust;
  /** The name of a colour file added to the studio (see colorLuts.ts), used after the sliders. */
  lut?: string;
  /** How much of the colour file shows, 0 to 1 (default 1). */
  lutAmount?: number;
}

export const FILTER_PRESETS = {
  blackAndWhite: { label: 'Black and white', adjust: { saturation: -1, contrast: 0.12 } },
  sepia: { label: 'Sepia', adjust: { colorize: 0.9, color: [1.12, 0.93, 0.68], contrast: 0.05, vignette: 0.25 } },
  warm: { label: 'Warm', adjust: { temperature: 0.45, saturation: 0.08 } },
  cool: { label: 'Cool', adjust: { temperature: -0.45, saturation: -0.08 } },
  fadedFilm: { label: 'Faded film', adjust: { fade: 0.55, saturation: -0.3, temperature: 0.15, grain: 0.35, vignette: 0.2 } },
  film1977: { label: '1977', adjust: { halation: 0.6, diffusion: 0.5, fringe: 0.3, fade: 0.18, saturation: -0.2, contrast: 0.05, temperature: 0.12, grain: 0.2, vignette: 0.15 } },
  noir: { label: 'Noir', adjust: { saturation: -1, contrast: 0.45, vignette: 0.6, grain: 0.3 } },
  vivid: { label: 'Vivid', adjust: { saturation: 0.35, contrast: 0.12 } },
  bleached: { label: 'Bleached', adjust: { saturation: -0.55, contrast: 0.4, exposure: 0.15 } },
  hologram: { label: 'Hologram', adjust: { colorize: 0.9, color: [0.55, 1, 1.5], scanlines: 0.8, fringe: 0.35, grain: 0.2, exposure: 0.25 } },
  nightVision: { label: 'Night vision', adjust: { colorize: 1, color: [0.35, 1.5, 0.4], exposure: 1, grain: 0.6, vignette: 0.7, scanlines: 0.25 } },
  dream: { label: 'Soft dream', adjust: { blur: 0.12, exposure: 0.25, fade: 0.2, saturation: -0.1, vignette: 0.3 } },
} as const satisfies Record<string, { label: string; adjust: FilterAdjust }>;

export type FilterPresetId = keyof typeof FILTER_PRESETS;
export const FILTER_PRESET_IDS = Object.keys(FILTER_PRESETS) as FilterPresetId[];

/** A filter worked out: every slider at the strength it shows, and the game effect with its own. */
export interface FilterLook {
  values: Record<FilterControl, number>;
  color: Vec3Tuple;
  effect: string | null;
  effectAmount: number;
  /** The colour files that show and how much of each, the strongest first. */
  luts: Array<{ name: string; amount: number }>;
}

const WHITE: Vec3Tuple = [1, 1, 1];

/** The sliders of a filter before its strength: the preset's, then the ones moved. */
export function filterSettings(filter: PictureFilter | null | undefined): FilterAdjust {
  const preset: { adjust: FilterAdjust } | undefined = filter?.preset ? FILTER_PRESETS[filter.preset] : undefined;
  return { ...preset?.adjust, ...filter?.adjust };
}

export function filterLook(filter: PictureFilter | null | undefined): FilterLook {
  const settings = filterSettings(filter);
  const amount = Math.max(0, Math.min(1, filter?.amount ?? 1));
  const values = {} as Record<FilterControl, number>;
  for (const name of FILTER_CONTROL_NAMES) values[name] = (settings[name] ?? 0) * amount;
  const effect = filter?.effect && amount > 0 ? filter.effect : null;
  return { values, color: settings.color ?? WHITE, effect, effectAmount: effect ? amount : 0, luts: mixLuts(filter?.lut ? [{ name: filter.lut, amount: amount * (filter.lutAmount ?? 1) }] : []) };
}

function mixLuts(luts: FilterLook['luts']): FilterLook['luts'] {
  const amounts = new Map<string, number>();
  for (const { name, amount } of luts) amounts.set(name, (amounts.get(name) ?? 0) + amount);
  return [...amounts].map(([name, amount]) => ({ name, amount })).filter(({ amount }) => amount > 1e-4).sort((a, b) => b.amount - a.amount);
}

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;

/** Part way from one look to another. Two different game effects take turns: the first goes, then the second comes. */
export function mixLooks(a: FilterLook, b: FilterLook, u: number): FilterLook {
  if (u <= 0) return a;
  if (u >= 1) return b;
  const values = {} as Record<FilterControl, number>;
  for (const name of FILTER_CONTROL_NAMES) values[name] = lerp(a.values[name], b.values[name], u);
  // A side with no wash has no colour of its own to pass through.
  const color: Vec3Tuple = !a.values.colorize ? b.color : !b.values.colorize ? a.color
    : [lerp(a.color[0], b.color[0], u), lerp(a.color[1], b.color[1], u), lerp(a.color[2], b.color[2], u)];
  let effect = a.effect ?? b.effect;
  let effectAmount = lerp(a.effectAmount, b.effectAmount, u);
  if (a.effect && b.effect && a.effect !== b.effect) {
    effect = u < 0.5 ? a.effect : b.effect;
    effectAmount = u < 0.5 ? a.effectAmount * (1 - u * 2) : b.effectAmount * (u * 2 - 1);
  }
  const luts = mixLuts([...a.luts.map((l) => ({ ...l, amount: l.amount * (1 - u) })), ...b.luts.map((l) => ({ ...l, amount: l.amount * u }))]);
  return { values, color, effect, effectAmount, luts };
}

/** Does the look change anything. */
export function isPlainLook(look: FilterLook): boolean {
  return !look.effect && !look.luts.length && FILTER_CONTROL_NAMES.every((name) => Math.abs(look.values[name]) < 1e-4);
}

/** The filter clips that count, in the order they are laid over each other: bottom track first. */
function filterClips(sequence: Pick<MachinimaSequence, 'tracks'>): FilterClip[] {
  return sequence.tracks.filter((track): track is EffectsTrack => track.kind === 'effects' && !track.muted).reverse()
    .flatMap((track) => track.clips.filter((clip): clip is FilterClip => clip.type === 'filter'));
}

/** The look at time `t`: the sequence's filter, eased to that of each filter clip while it lasts. */
export function filterAt(sequence: MachinimaSequence, t: number): FilterLook {
  let look = filterLook(sequence.filter);
  const total = sequenceDuration(sequence);
  for (const clip of filterClips(sequence)) {
    const weight = clipWeight(clip, t, total);
    if (weight > 0) look = mixLooks(look, filterLook(clip.filter), weight);
  }
  return look;
}

const named = (sequence: Pick<MachinimaSequence, 'filter' | 'tracks'>, field: 'effect' | 'lut'): string[] =>
  [...new Set([sequence.filter, ...filterClips(sequence).map((clip) => clip.filter)].flatMap((filter): string[] => (filter?.[field] ? [filter[field]] : [])))];

/** Every game effect a sequence can show, to load what they draw with ahead of time. */
export function filterEffects(sequence: Pick<MachinimaSequence, 'filter' | 'tracks'>): string[] {
  return named(sequence, 'effect');
}

/** Every colour file a sequence can show. */
export function filterLuts(sequence: Pick<MachinimaSequence, 'filter' | 'tracks'>): string[] {
  return named(sequence, 'lut');
}

/** What a filter is called on the timeline. */
export function filterName(filter: PictureFilter | null | undefined, effectLabel: (id: string) => string = (id) => id): string {
  if (!filter) return 'none';
  const parts = [filter.preset ? FILTER_PRESETS[filter.preset]?.label : null, filter.effect ? effectLabel(filter.effect) : null, filter.lut?.replace(/\.cube$/i, '')].filter(Boolean);
  if (!parts.length) return Object.keys(filter.adjust ?? {}).length ? 'custom' : 'none';
  return parts.join(' + ');
}

/** Problems with a filter from a file, each starting with `where`. */
export function checkFilter(input: unknown, where: string, errors: string[]): void {
  if (!input || typeof input !== 'object' || Array.isArray(input)) { errors.push(`${where} must be an object`); return; }
  const f = input as Record<string, unknown>;
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (f.preset !== undefined && !FILTER_PRESET_IDS.includes(f.preset as FilterPresetId)) errors.push(`${where}.preset must be one of ${FILTER_PRESET_IDS.join(', ')}`);
  if (f.effect !== undefined && (typeof f.effect !== 'string' || !f.effect.trim())) errors.push(`${where}.effect must be the name of a game effect`);
  if (f.amount !== undefined && (!num(f.amount) || f.amount < 0 || f.amount > 1)) errors.push(`${where}.amount must be from 0 to 1`);
  if (f.lut !== undefined && (typeof f.lut !== 'string' || !f.lut.trim())) errors.push(`${where}.lut must be the name of a colour file`);
  if (f.lutAmount !== undefined && (!num(f.lutAmount) || f.lutAmount < 0 || f.lutAmount > 1)) errors.push(`${where}.lutAmount must be from 0 to 1`);
  if (f.adjust === undefined) return;
  if (!f.adjust || typeof f.adjust !== 'object' || Array.isArray(f.adjust)) { errors.push(`${where}.adjust must be an object`); return; }
  for (const [name, value] of Object.entries(f.adjust)) {
    if (name === 'color') {
      if (!Array.isArray(value) || value.length !== 3 || !value.every(num)) errors.push(`${where}.adjust.color must be [r, g, b]`);
      continue;
    }
    const control = Object.prototype.hasOwnProperty.call(FILTER_CONTROLS, name) ? FILTER_CONTROLS[name as FilterControl] : null;
    if (!control) errors.push(`${where}.adjust.${name} is not a filter control`);
    else if (!num(value) || value < control.min || value > control.max) errors.push(`${where}.adjust.${name} must be from ${control.min} to ${control.max}`);
  }
}
