import { overlayMotion } from '@engine/machinima/titleMotion';
import { spriteLayer } from '@engine/machinima/titles';
import { splitClip } from '@engine/machinima/sequenceItems';
import { validateSequence, type MachinimaSequence, type TitleClip } from '@engine/machinima/MachinimaSequence';
import { spriteInstances, spriteRect, typedParts, type SpriteLayer } from '@engine/render/gpu/GpuPictureLayers';

const title = (extra: Partial<TitleClip> = {}): TitleClip => ({ id: 't', type: 'title', t: 2, length: 6, text: 'Title', size: 0.1, ...extra });
const film = (clip: unknown): MachinimaSequence => ({
  version: 2, name: 'x',
  tracks: [
    { id: 'c', kind: 'camera', shots: [{ id: 's', length: 20, keys: [{ id: 'k', t: 0, pos: [0, 0, 0], look: { point: [1, 0, 0] } }] }] },
    { id: 'o', kind: 'overlay', clips: [clip] },
  ],
} as unknown as MachinimaSequence);
const SPRITE = { width: 220, height: 120, pad: 10 };
/** Left, top, right, bottom in pixels of a 2000 by 1000 picture. */
const box = (clip: TitleClip, t: number, sprite = SPRITE) => {
  const [l, b, r, top] = spriteRect(spriteLayer(clip, 1, undefined, t) as SpriteLayer, sprite, 2000, 1000);
  return [(l + 1) * 1000, (1 - top) * 500, (r + 1) * 1000, (1 - b) * 500];
};
const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 3));

describe('overlayMotion', () => {
  it('leaves a title that has none where it was', () => {
    expect(overlayMotion(title(), 3)).toBeUndefined();
    expect(spriteLayer(title(), 1)).not.toHaveProperty('motion');
  });

  it('slides from wholly off the picture into its place, and off the other side', () => {
    const c = title({ moveIn: { type: 'slide', length: 1 }, moveOut: { type: 'slide', length: 1 } });
    const place = box(title(), 4);
    expect(box(c, 2)[2]).toBeCloseTo(0);
    near(box(c, 3), place);
    near(box(c, 5), place);
    expect(box(c, 8)[0]).toBeCloseTo(2000);
    expect(box(title({ moveIn: { type: 'slide', length: 1, side: 'right' } }), 2)[0]).toBeCloseTo(2000);
  });

  it('rises from below, and grows about its middle', () => {
    const place = box(title(), 4);
    expect(box(title({ moveIn: { type: 'rise', length: 1 } }), 2)[1]).toBeGreaterThan(place[1]);
    const [l, t, r, b] = box(title({ moveIn: { type: 'zoom', length: 1 } }), 2);
    expect(r - l).toBeCloseTo(220 * 0.8);
    expect((l + r) / 2).toBeCloseTo((place[0] + place[2]) / 2);
    expect((t + b) / 2).toBeCloseTo((place[1] + place[3]) / 2);
  });

  it('drifts at a steady pace, drawn twice as fine and as large as before', () => {
    const c = title({ drift: { type: 'zoomIn', amount: 0.1 } });
    const width = (t: number) => { const [l, , r] = box(c, t, { width: 440, height: 240, pad: 20 }); return r - l; };
    expect(width(2)).toBeCloseTo(220);
    expect(width(5)).toBeCloseTo(231);
    expect(width(8)).toBeCloseTo(242);
    const left = title({ drift: { type: 'left', amount: 0.1 } });
    expect(overlayMotion(left, 2)!.shift[0]).toBeCloseTo(0.05);
    expect(overlayMotion(left, 8)!.shift[0]).toBeCloseTo(-0.05);
  });

  it('fits a way in and out that are longer than the clip into it', () => {
    const c = title({ length: 1, moveIn: { type: 'type', length: 5 }, moveOut: { type: 'type', length: 5 } });
    expect(overlayMotion(c, 2.5)!.shown).toBeCloseTo(0.5);
    expect(overlayMotion(c, 3)!.shown).toBe(0);
  });
});

describe('typing and wiping', () => {
  const lines = [{ top: 10, bottom: 60, ends: [50, 100, 150] }, { top: 60, bottom: 110, ends: [40, 80] }];

  it('shows letters one after another, over every line', () => {
    expect(typedParts(lines, 0, 200, 120)).toEqual([]);
    expect(typedParts(lines, 0.4, 200, 120)).toEqual([[0, 0, 0.5, 0.5]]);
    expect(typedParts(lines, 0.8, 200, 120)).toEqual([[0, 0, 1, 0.5], [0, 0.5, 0.2, 1]]);
    expect(typedParts(lines, 1, 200, 120)).toEqual([[0, 0, 1, 0.5], [0, 0.5, 1, 1]]);
  });

  it('draws one rectangle for each line only while it is typed', () => {
    const c = title({ moveIn: { type: 'type', length: 1 } });
    const count = (t: number) => spriteInstances(spriteLayer(c, 1, undefined, t) as SpriteLayer, { ...SPRITE, lines }, 2000, 1000).length / 16;
    expect([2, 2.9, 3].map(count)).toEqual([0, 2, 1]);
  });

  it('uncovers from one side and covers from that side again', () => {
    const c = title({ moveIn: { type: 'wipe', length: 1 }, moveOut: { type: 'wipe', length: 1 } });
    const wipe = (t: number) => spriteInstances(spriteLayer(c, 1, undefined, t) as SpriteLayer, SPRITE, 2000, 1000).slice(12);
    expect(wipe(2).slice(0, 3)).toEqual([0, 0, 0]);
    expect(wipe(4)[0]).toBeGreaterThan(1);
    expect(wipe(8)[1]).toBeGreaterThan(1);
  });
});

describe('a sequence with moving titles', () => {
  const problems = (extra: unknown) => validateSequence(film({ ...title(), ...(extra as object) })).errors;

  it('is checked', () => {
    expect(problems({ moveIn: { type: 'type', length: 1 }, moveOut: { type: 'wipe', length: 1, side: 'left' }, drift: { type: 'up' } })).toEqual([]);
    expect(problems({ moveIn: { type: 'spin', length: 1 } })).toHaveLength(1);
    expect(problems({ moveIn: { type: 'rise', length: 0 } })).toHaveLength(1);
    expect(problems({ drift: { type: 'zoomIn', amount: 3 } })).toHaveLength(1);
    expect(validateSequence(film({ id: 'i', type: 'image', t: 0, length: 2, image: 'logo', size: 0.2, moveIn: { type: 'type', length: 1 } })).errors).toHaveLength(1);
  });

  it('keeps the way in and out at the outer ends when a title is split', () => {
    const s = film(title({ moveIn: { type: 'rise', length: 1 }, moveOut: { type: 'rise', length: 1 } }));
    const second = splitClip(s, 't', 5) as TitleClip;
    const first = (s.tracks[1] as { clips: TitleClip[] }).clips[0];
    expect([!!first.moveIn, !!first.moveOut, !!second.moveIn, !!second.moveOut]).toEqual([true, false, false, true]);
  });
});
