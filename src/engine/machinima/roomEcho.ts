import type { EchoLayer } from "@engine/audio/echoLayers";
import { clipWeight } from "@engine/machinima/clips";
import { sequenceDuration, type MachinimaSequence, type RoomEchoClip, type SoundTrack } from "@engine/machinima/MachinimaSequence";

/**
 * The echo a sequence gives the game's sound in place of the room's own. Left
 * alone, the echo is the game's: that of the room the character is in, even
 * when the camera is somewhere else.
 *
 * @file roomEcho.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface RoomEcho {
  /** One of the game's echoes, by the number rooms have for it, or none. */
  type: number | 'none';
  /** The room it was taken from, to show; the echo itself is `type`. */
  room?: string;
  /** How loud the echo is: 1 (the default) is as the game plays it. */
  amount?: number;
}

export const MAX_ECHO = 2;

/** Every echo the sequence lays over the game's at `t`, the lowest first: its own setting, then the clips up from the bottom track. */
export function echoAt(sequence: Pick<MachinimaSequence, 'tracks' | 'echo'>, t: number): EchoLayer[] {
  const layers: EchoLayer[] = [];
  const lay = (echo: RoomEcho, weight: number) => { if (weight > 0) layers.push({ type: echo.type, amount: echo.amount ?? 1, weight }); };
  if (sequence.echo) lay(sequence.echo, 1);
  const total = sequenceDuration(sequence as MachinimaSequence);
  const tracks = sequence.tracks.filter((track): track is SoundTrack => track.kind === 'sound' && !track.muted).reverse();
  for (const track of tracks) {
    for (const clip of track.clips) if (clip.type === 'roomEcho') lay(clip.echo, clipWeight(clip, t, total));
  }
  return layers;
}

export function checkEcho(value: unknown, where: string, errors: string[]): void {
  const echo = value as Record<string, unknown> | null;
  if (!echo || typeof echo !== 'object' || Array.isArray(echo)) { errors.push(`${where} must be {type, amount}`); return; }
  if (echo.type !== 'none' && !(Number.isInteger(echo.type) && (echo.type as number) >= 0)) errors.push(`${where}.type must be "none" or the number of an echo`);
  if (echo.room !== undefined && typeof echo.room !== 'string') errors.push(`${where}.room must be the name of a room`);
  if (echo.amount !== undefined && !(typeof echo.amount === 'number' && echo.amount >= 0 && echo.amount <= MAX_ECHO)) errors.push(`${where}.amount must be from 0 to ${MAX_ECHO}`);
}

/** What an echo clip does, in a few words. */
export function echoSummary({ echo }: Pick<RoomEchoClip, 'echo'>, nameOf: (type: number) => string = (type) => `echo ${type}`): string {
  if (echo.type === 'none') return 'none';
  const amount = echo.amount ?? 1;
  return `${echo.room ?? nameOf(echo.type)}${amount === 1 ? '' : ` ${Math.round(amount * 100)}%`}`;
}
