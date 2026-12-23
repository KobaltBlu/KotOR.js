import type { EAXPreset } from "@engine/audio/EAXReverbTypes";
import { EAXPresets } from "@engine/audio/EAXPresets";

/**
 * Echoes laid over the one of the room the game is in, for tools that choose
 * their own (a machinima sequence does). The game goes on keeping track of
 * its room underneath, and has it back when the layers go.
 *
 * @file echoLayers.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface EchoLayer {
  /** An EnvAudio number, as rooms have, or no echo at all. */
  type: number | 'none';
  /** How loud the echo is, where 1 is as the game plays it. */
  amount: number;
  /** How much of what is under it this takes the place of, from 0 to 1. */
  weight: number;
}

/** What is heard: the echo's settings (null when there is none to hear), and how loud it is. */
export interface Echo { preset: EAXPreset | null; level: number }

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

function mixPresets(a: EAXPreset, b: EAXPreset, k: number): EAXPreset {
  const from = a as unknown as Record<string, unknown>;
  const mixed: Record<string, unknown> = {};
  for(const [name, to] of Object.entries(b)){
    const was = from[name];
    if(typeof to === 'number' && typeof was === 'number') mixed[name] = lerp(was, to, k);
    else if(Array.isArray(to) && Array.isArray(was)) mixed[name] = to.map((v, i) => lerp(was[i], v, k));
    else mixed[name] = k < 0.5 ? was : to;
  }
  return mixed as unknown as EAXPreset;
}

/** The echo with this type; below 0 there is none, as in a room without one. */
function echoOf(type: number | 'none', amount: number): Echo {
  const preset = type === 'none' || type < 0 ? null : (EAXPresets.PresetFromIndex(type) as EAXPreset | undefined) ?? null;
  return { preset, level: preset ? amount : 0 };
}

/** The game's own echo with the layers over it, the first one lowest. */
export function layEchoes(gameType: number, layers: readonly EchoLayer[]): Echo {
  return layers.reduce<Echo>((under, { type, amount, weight }) => {
    const over = echoOf(type, amount);
    return {
      // A fade to or from silence keeps the echo there is.
      preset: under.preset && over.preset ? (weight >= 1 ? over.preset : mixPresets(under.preset, over.preset, weight)) : over.preset ?? under.preset,
      level: lerp(under.level, over.level, weight),
    };
  }, echoOf(gameType, 1));
}
