/**
 * What a sequence lays over the picture (bars, fades and colours), and how
 * fast the world runs.
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import { changesSpeed, overlaysAt, speedAt } from '@engine/machinima/picture';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';
import { setTrack } from '@engine/machinima/tracks';
import { pictureLayerRects } from '@engine/render/gpu/GpuPictureLayers';
import { make, shot, trackOf } from './fixtures';

const film = (overlay: any[], effects: any[] = []) => make({ shots: [shot(10)], overlay, effects });
const WIDE = 16 / 9;

describe('overlays', () => {
  it('slide bars in from the edges of the screen and out again', () => {
    const s = film([{ t: 2, length: 4, type: 'bars', aspect: 2.39, fadeIn: 1, fadeOut: 1 }]);
    const aspect = (t: number) => (overlaysAt(s, t, WIDE)[0] as any)?.aspect;
    expect(aspect(1)).toBeUndefined();
    expect(aspect(2.5)).toBeCloseTo((WIDE + 2.39) / 2);
    expect(aspect(4)).toBeCloseTo(2.39);
    expect(aspect(6)).toBeUndefined();
  });

  it('draw the topmost track last, and nothing of a muted one', () => {
    const s = film([{ t: 0, length: 10, type: 'solid', color: [1, 0, 0], opacity: 0.5 }]);
    s.tracks.splice(1, 0, { id: 'low', kind: 'overlay', clips: [{ id: 'b', t: 0, length: 10, type: 'bars', aspect: 2 }] });
    expect(overlaysAt(s, 5, WIDE)).toEqual([{ kind: 'bars', aspect: 2 }, { kind: 'solid', color: [1, 0, 0], opacity: 0.5 }]);
    setTrack(trackOf(s, 'overlay'), { muted: true });
    expect(overlaysAt(s, 5, WIDE)).toHaveLength(1);
  });

  it('stay black to the end after a fade out', () => {
    const s = film([{ t: 8, length: 2, type: 'solid', fadeIn: 1 }]);
    expect(overlaysAt(s, 8.5, WIDE)).toEqual([{ kind: 'solid', color: [0, 0, 0], opacity: 0.5 }]);
    expect(overlaysAt(s, 10, WIDE)).toEqual([{ kind: 'solid', color: [0, 0, 0], opacity: 1 }]);
  });

  it('become rectangles: two bars, or the whole frame', () => {
    const rects = pictureLayerRects([{ kind: 'bars', aspect: 2 }, { kind: 'solid', color: [0, 0, 1], opacity: 0.25 }], 1600, 1600);
    const numbers = [];
    for (let i = 0; i < rects.length; i += 8) numbers.push(rects.slice(i, i + 8));
    expect(numbers).toEqual([
      [-1, -1, 1, -0.5, 0, 0, 0, 1], [-1, 0.5, 1, 1, 0, 0, 0, 1], [-1, -1, 1, 1, 0, 0, 1, 0.25],
    ]);
    // Bars at the sides for a narrower frame, and none for the screen's own shape.
    expect(pictureLayerRects([{ kind: 'bars', aspect: 1 }], 1600, 800).slice(0, 4)).toEqual([-1, -1, -0.5, 1]);
    expect(pictureLayerRects([{ kind: 'bars', aspect: 2 }], 1600, 800)).toEqual([]);
  });
});

describe('the speed of the world', () => {
  it('eases to each clip and back, and is normal without any', () => {
    const s = film([], [{ t: 2, length: 4, type: 'speed', value: 0.5, fadeIn: 1 }]);
    expect([1, 2.5, 4, 6].map((t) => speedAt(s, t))).toEqual([1, 0.75, 0.5, 1]);
    expect([changesSpeed(s), changesSpeed(film([]))]).toEqual([true, false]);
  });
});

describe('what the director shows', () => {
  afterEach(() => { MachinimaDirector.stop(); MachinimaDirector.sequence = null; });

  it('is laid over a scrubbed picture and gone once it lets go', () => {
    MachinimaDirector.load(film([{ t: 0, length: 10, type: 'solid' }]));
    expect(MachinimaDirector.layersNow(WIDE)).toEqual([]);
    MachinimaDirector.scrub(3);
    expect(MachinimaDirector.layersNow(WIDE)).toHaveLength(1);
    MachinimaDirector.stop();
    expect(MachinimaDirector.layersNow(WIDE)).toEqual([]);
  });
});
