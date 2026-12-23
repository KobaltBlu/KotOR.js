import { sequenceDuration, type BarsClip, type EffectsTrack, type MachinimaSequence, type OverlayTrack } from "@engine/machinima/MachinimaSequence";
import { clipWeight } from "@engine/machinima/clips";
import { spriteLayer } from "@engine/machinima/titles";
import type { PictureLayer } from "@engine/render/gpu/GpuPictureLayers";

/**
 * What a sequence lays over the picture at a time, and how fast the world
 * runs. Both come from the time alone, so a scrub, a preview started part-way
 * and a take all show the same.
 *
 * @file picture.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** What the overlay tracks draw at `t` on a screen of this aspect, in drawing order: the topmost track last, and bars before the rest of their track, so they never cut into a title. Bars slide in and out. */
export function overlaysAt(sequence: MachinimaSequence, t: number, screenAspect: number): PictureLayer[] {
  const out: PictureLayer[] = [];
  const total = sequenceDuration(sequence);
  const shown = sequence.tracks.filter((x): x is OverlayTrack => x.kind === 'overlay' && !x.muted).reverse()
    .flatMap((track) => [...track.clips.filter((clip) => clip.type === 'bars'), ...track.clips.filter((clip) => clip.type !== 'bars')].map((clip) => ({ clip, weight: clipWeight(clip, t, total) }))).filter(({ weight }) => weight > 0);
  const barsAspect = (clip: BarsClip, weight: number) => screenAspect + (clip.aspect - screenAspect) * weight;
  // The shape furthest from the screen's leaves the least of the picture.
  const bars = shown.flatMap(({ clip, weight }) => (clip.type === 'bars' ? [barsAspect(clip, weight)] : []))
    .sort((a, b) => Math.abs(Math.log(b / screenAspect)) - Math.abs(Math.log(a / screenAspect)))[0];
  for (const { clip, weight } of shown) {
    switch (clip.type) {
      case 'bars': out.push({ kind: 'bars', aspect: barsAspect(clip, weight) }); break;
      case 'title': case 'image': out.push(spriteLayer(clip, weight, bars, t)); break;
      case 'solid': out.push({ kind: 'solid', color: clip.color ?? [0, 0, 0], opacity: (clip.opacity ?? 1) * weight }); break;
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
