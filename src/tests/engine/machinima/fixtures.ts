import { expect } from '@jest/globals';
import { validateSequence, type CameraShot, type Clip, type MachinimaSequence, type SequenceTrack } from '@engine/machinima/MachinimaSequence';
import { cameraTrack, clipTracks } from '@engine/machinima/tracks';

/** Short ways to write sequences in tests. */

export const key = (t: number, x = t, extra: Record<string, unknown> = {}) =>
  ({ t, pos: [x, 0, 2], look: { quat: [0, 0, 0, 1] }, ...extra }) as any;

export const shot = (length: number, keys: any[] = [key(0)], extra: Partial<CameraShot> = {}) => ({ length, keys, ...extra }) as CameraShot;

/** A sequence with these tracks (plain shots make the camera's), tidied and known to be good. */
export function make(parts: { shots?: any[]; overlay?: any[]; effects?: any[]; sound?: any[]; actors?: Record<string, any[]> } & Record<string, unknown> = {}): MachinimaSequence {
  const { shots = [], overlay, effects, sound, actors = {}, ...rest } = parts;
  const { sequence, errors } = validateSequence({
    version: 2, name: 'x', ...rest,
    tracks: [
      ...(overlay ? [{ kind: 'overlay', clips: overlay }] : []), ...(effects ? [{ kind: 'effects', clips: effects }] : []),
      { kind: 'camera', shots }, ...Object.entries(actors).map(([tag, clips]) => ({ kind: 'actor', tag, clips })),
      ...(sound ? [{ kind: 'sound', follow: false, clips: sound }] : []),
    ],
  });
  expect(errors).toEqual([]);
  return sequence!;
}

export const shotsOf = (s: MachinimaSequence) => cameraTrack(s)!.shots;
export const clipsOf = (s: MachinimaSequence) => clipTracks(s).flatMap((t) => t.clips as Clip[]);
export const trackOf = (s: MachinimaSequence, kind: SequenceTrack['kind']) => s.tracks.find((t) => t.kind === kind) as any;
/** Every clip as [type, start] or [type, start, end]. */
export const times = (s: MachinimaSequence) => clipsOf(s).map((c: any) => (c.length === undefined ? [c.type, c.t] : [c.type, c.t, +(c.t + c.length).toFixed(6)]));
