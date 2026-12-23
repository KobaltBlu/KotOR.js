import type { VideoEffect } from "@engine/render/VideoEffect";

/**
 * The game's own full-screen effects, as filters: every row of its
 * videoeffects.2da (rows a mod adds included), and the two the engine holds
 * itself, the Force Speed blur and overbrighten.
 *
 * @file gameEffects.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export const SPEED_BLUR_EFFECT = 'speed_blur';
export const OVERBRIGHTEN_EFFECT = 'overbrighten';

export interface GameEffect {
  /** What a filter's `effect` holds: the 2DA label without VIDEO_EFFECT_, in lower case. */
  id: string;
  label: string;
  /** Other ids that look exactly the same. */
  aliases: string[];
  /** Its strength can be anything between off and on; otherwise it switches on at half. */
  blends: boolean;
}

type Row = Pick<VideoEffect, 'label' | 'enableSaturation' | 'enableScanNoise' | 'enableClairVoyance' | 'enableClairVoyanceFull' | 'enableForceSight' | 'enableFury' | 'furyLevel' | 'saturation' | 'modulation'>;

const LABELS: Record<string, string> = {
  security_camera: 'Security camera (blue)',
  freelook_hk47: 'HK-47 view (red)',
  clairvoyance: 'Clairvoyance',
  forcesight: 'Force Sight',
  clairvoyancefull: 'Clairvoyance, strong',
  fury_1: 'Fury 1',
  fury_2: 'Fury 2',
  fury_3: 'Fury 3',
  freelook_b4d4: 'B-4D4 view (amber)',
  freelook_senball: 'Remote view (green)',
  speed_blur: 'Force Speed blur',
};

export const effectId = (label: string | null | undefined): string => (label ?? '').trim().toLowerCase().replace(/^video_effect_/, '');

/** An effect's name, whichever game it is from. */
export function effectName(id: string): string {
  const key = effectId(id);
  return LABELS[key] ?? (key.charAt(0).toUpperCase() + key.slice(1)).replace(/_/g, ' ');
}

/** What decides how a row looks. Force Sight's grey scene skips the clairvoyance warp. */
const lookOf = (row: Row): string => JSON.stringify([
  row.enableSaturation && [row.saturation, row.modulation.red, row.modulation.green, row.modulation.blue],
  row.enableScanNoise, row.enableForceSight || [row.enableClairVoyance, row.enableClairVoyanceFull], row.enableFury && row.furyLevel,
]);

/** The effects this game has, one entry per look. */
export function gameEffects(rows: ReadonlyArray<Row | undefined>): GameEffect[] {
  const seen = new Map<string, GameEffect>();
  for (const row of rows) {
    const id = effectId(row?.label);
    if (!row || !id) continue;
    if (!row.enableSaturation && !row.enableScanNoise && !row.enableClairVoyance && !row.enableClairVoyanceFull && !row.enableForceSight && !row.enableFury) continue;
    const look = lookOf(row);
    const same = seen.get(look);
    if (same) same.aliases.push(id);
    else seen.set(look, { id, label: effectName(id), aliases: [], blends: !row.enableForceSight });
  }
  return [
    ...seen.values(),
    { id: SPEED_BLUR_EFFECT, label: effectName(SPEED_BLUR_EFFECT), aliases: [], blends: true },
    { id: OVERBRIGHTEN_EFFECT, label: effectName(OVERBRIGHTEN_EFFECT), aliases: [], blends: false },
  ];
}

export function findGameEffect(effects: readonly GameEffect[], id: string): GameEffect | undefined {
  const key = effectId(id);
  return effects.find((e) => e.id === key || e.aliases.includes(key));
}

/** The 2DA row of an effect, or undefined for one of the engine's own (or one this game lacks). */
export function gameEffectRow<T extends Row>(rows: ReadonlyArray<T | undefined>, id: string): T | undefined {
  const key = effectId(id);
  return rows.find((row) => !!row && effectId(row.label) === key);
}
