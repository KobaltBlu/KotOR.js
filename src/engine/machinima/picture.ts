import { sequenceDuration, type EffectsTrack, type MachinimaSequence, type OverlayTrack } from "@engine/machinima/MachinimaSequence";
import { clipWeight } from "@engine/machinima/clips";
import type { PictureLayer } from "@engine/render/gpu/GpuPictureLayers";

/**
 * What a sequence lays over the picture at a time, and how fast the world
 * runs. Both come from the time alone, so a scrub, a preview started part-way
 * and a take all show the same.
 *
 * @file picture.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** What the overlay tracks draw at `t` on a screen of this aspect, in drawing order: the topmost track last. Bars slide in and out. */
export function overlaysAt(sequence: MachinimaSequence, t: number, screenAspect: number): PictureLayer[] {
  const out: PictureLayer[] = [];
  const total = sequenceDuration(sequence);
  for (const track of sequence.tracks.filter((x): x is OverlayTrack => x.kind === 'overlay' && !x.muted).reverse()) {
    for (const clip of track.clips) {
      const weight = clipWeight(clip, t, total);
      if (weight <= 0) continue;
      if (clip.type === 'bars') out.push({ kind: 'bars', aspect: screenAspect + (clip.aspect - screenAspect) * weight });
      else out.push({ kind: 'solid', color: clip.color ?? [0, 0, 0], opacity: (clip.opacity ?? 1) * weight });
    }
  }
  return out;
}

const speedTracks = (sequence: Pick<MachinimaSequence, 'tracks'>) =>
  sequence.tracks.filter((track): track is EffectsTrack => track.kind === 'effects' && !track.muted && track.clips.some((clip) => clip.type === 'speed')).reverse();

/** Does the sequence change the world's speed anywhere. */
export function changesSpeed(sequence: Pick<MachinimaSequence, 'tracks'>): boolean {
  return speedTracks(sequence).length > 0;
}

/** The world's speed at `t`: normal, eased to that of each speed clip while it lasts. */
export function speedAt(sequence: MachinimaSequence, t: number): number {
  let speed = 1;
  const total = sequenceDuration(sequence);
  for (const track of speedTracks(sequence)) {
    for (const clip of track.clips) if (clip.type === 'speed') speed += (clip.value - speed) * clipWeight(clip, t, total);
  }
  return speed;
}
