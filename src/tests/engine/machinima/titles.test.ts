/**
 * Titles and images on the picture: the ready-made ones, the watermark that
 * keeps the length of the sequence, and where each is drawn.
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import { setClipLength, trimClipStart } from '@engine/machinima/clips';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';
import { sequenceDuration, validateSequence, type MachinimaSequence } from '@engine/machinima/MachinimaSequence';
import { overlaysAt } from '@engine/machinima/picture';
import { freeImageName, loadOverlays } from '@engine/machinima/pictureImages';
import { copyItems, moveItems, noItems, pasteItems } from '@engine/machinima/sequenceItems';
import { addShot, removeShot, setShotLength, splitShot, trimShotStart } from '@engine/machinima/sequenceShots';
import { TITLE_STYLES, addWatermark, findWatermark, placeAnchor, removeWatermark, titleClips, wrapText } from '@engine/machinima/titles';
import { findClip } from '@engine/machinima/tracks';
import { pictureLayerRects, spriteRect, type SpriteLayer } from '@engine/render/gpu/GpuPictureLayers';
import { key, make, shot, shotsOf } from './fixtures';

const WIDE = 16 / 9;
const reload = (s: MachinimaSequence) => validateSequence(JSON.parse(JSON.stringify(s)));

describe('the watermark', () => {
  const marked = () => { const s = make({ shots: [shot(4), shot(6)] }); return { s, clip: addWatermark(s) }; };

  it('is the logo at the bottom right, half see-through, on the top track, for the whole sequence', () => {
    const { s, clip } = marked();
    expect(clip).toMatchObject({ type: 'image', image: 'logo', place: 'bottomRight', opacity: 0.5, t: 0, length: 10, whole: true });
    expect(s.tracks[0]).toMatchObject({ kind: 'overlay', name: 'Watermark', follow: false });
    expect(reload(s).errors).toEqual([]);
    for (const t of [0, 5, 10]) expect(overlaysAt(s, t, WIDE)).toMatchObject([{ kind: 'sprite', opacity: 0.5, anchor: [1, 1] }]);
  });

  it('is put on once and taken off with its track', () => {
    const { s, clip } = marked();
    expect(addWatermark(s)).toBe(clip);
    expect(s.tracks).toHaveLength(2);
    removeWatermark(s);
    expect([findWatermark(s), s.tracks.length]).toEqual([undefined, 1]);
  });

  it('leaves its track when something else is on it', () => {
    const { s } = marked();
    findWatermark(s)!.track.clips.push({ id: 'b', type: 'bars', t: 0, length: 1, aspect: 2 });
    removeWatermark(s);
    expect(s.tracks[0]).toMatchObject({ name: 'Watermark', clips: [{ id: 'b' }] });
  });

  it('stays as long as the shots, whatever is done to them, even on a track that follows', () => {
    const { s, clip } = marked();
    delete findWatermark(s)!.track.follow;
    const covers = () => { expect([clip.t, clip.length]).toEqual([0, sequenceDuration(s)]); expect(findWatermark(s)?.clip).toBe(clip); };
    addShot(s, key(0), undefined, 3); covers();
    setShotLength(s, shotsOf(s)[0].id, 7.5); covers();
    trimShotStart(s, shotsOf(s)[1].id, 2); covers();
    splitShot(s, 3); covers();
    removeShot(s, shotsOf(s)[0].id); covers();
    expect(clip.length).toBeCloseTo(11.5);
  });

  it('can go on before there are shots, and does not make the first one longer', () => {
    const s = make();
    const clip = addWatermark(s);
    expect(sequenceDuration(s)).toBe(0);
    addShot(s, key(0), undefined, 2);
    expect([shotsOf(s)[0].length, clip.length]).toEqual([2, 2]);
  });

  it('stops lasting the whole sequence when it is given ends of its own, and does not move', () => {
    const { s, clip } = marked();
    const items = { ...noItems(), clips: [clip.id] };
    moveItems(s, items, 1);
    expect([clip.t, clip.whole]).toEqual([0, true]);
    setClipLength(clip, 5);
    expect([clip.length, clip.whole]).toEqual([5, undefined]);
    clip.whole = true;
    trimClipStart(clip, 1);
    expect([clip.t, clip.length, clip.whole]).toEqual([1, 4, undefined]);
  });

  it('is an ordinary clip when pasted', () => {
    const { s, clip } = marked();
    const { items } = pasteItems(s, copyItems(s, { ...noItems(), clips: [clip.id] }), 0);
    expect(findClip(s, items.clips[0])!.clip).toMatchObject({ image: 'logo', length: 10 });
    expect(findClip(s, items.clips[0])!.clip).not.toHaveProperty('whole');
  });
});

describe('ready-made titles', () => {
  afterEach(() => { MachinimaDirector.stop(); MachinimaDirector.sequence = null; MachinimaDirector.watermarkNew = false; });

  it('can all play as they are, and end with the sequence', () => {
    for (const { id } of TITLE_STYLES) {
      const clips = titleClips(id, 8, 10);
      expect(reload(make({ shots: [shot(10)], overlay: clips as any[] })).errors).toEqual([]);
      const last = clips[clips.length - 1] as any;
      expect({ id, end: last.t + last.length }).toEqual({ id, end: 10 });
    }
  });

  it('go on as one edit, with the words over the black of an end card', () => {
    MachinimaDirector.load(make({ shots: [shot(10)] }));
    const id = MachinimaDirector.addTitle('endCard', 5);
    const sequence = MachinimaDirector.sequence!;
    expect(findClip(sequence, id)!.clip).toMatchObject({ type: 'title' });
    expect(overlaysAt(sequence, 7, WIDE).map((layer) => layer.kind)).toEqual(['solid', 'sprite']);
    MachinimaDirector.undo();
    expect(overlaysAt(MachinimaDirector.sequence!, 7, WIDE)).toEqual([]);
  });

  it('go on a track of their own under the watermark', () => {
    MachinimaDirector.load(make({ shots: [shot(10)] }));
    MachinimaDirector.edit((s) => { addWatermark(s); });
    const ids = [MachinimaDirector.addTitle('title', 1), MachinimaDirector.addTitle('subtitle', 5)];
    const { tracks } = MachinimaDirector.sequence!;
    expect(tracks.map((t) => t.name ?? t.kind)).toEqual(['Watermark', 'overlay', 'camera']);
    expect((tracks[1] as any).clips.map((c: any) => c.id)).toEqual(ids);
  });

  it('are refused without words or with an unknown place', () => {
    const clip = { type: 'title', t: 0, length: 1, text: ' ', size: 0.1, place: 'middle' };
    const { errors } = validateSequence({ version: 2, name: 'x', tracks: [{ kind: 'overlay', clips: [clip] }] });
    expect(errors).toEqual([expect.stringContaining('.text must have some words'), expect.stringContaining('.place must be one of')]);
  });

  it('give new sequences a watermark only when asked', () => {
    expect(findWatermark(MachinimaDirector.create())).toBeUndefined();
    MachinimaDirector.watermarkNew = true;
    expect(findWatermark(MachinimaDirector.create())).toBeDefined();
  });

  it('show safe margins while the camera is held, never in a preview', () => {
    MachinimaDirector.load(make({ shots: [shot(10)] }));
    MachinimaDirector.safeMargins = true;
    try {
      expect(MachinimaDirector.layersNow(WIDE)).toEqual([]);
      MachinimaDirector.scrub(1);
      expect(MachinimaDirector.layersNow(WIDE)).toEqual([{ kind: 'guides' }]);
      MachinimaDirector.state = 'preview';
      expect(MachinimaDirector.layersNow(WIDE)).toEqual([]);
      MachinimaDirector.state = 'playing';
      expect(MachinimaDirector.layersNow(WIDE)).toEqual([]);
    } finally { MachinimaDirector.safeMargins = false; MachinimaDirector.state = 'idle'; }
    expect(pictureLayerRects([{ kind: 'guides' }], 1920, 1080)).toHaveLength(2 * 4 * 8);
  });
});

describe('drawing', () => {
  const at = (place: Parameters<typeof placeAnchor>[0], more: Partial<SpriteLayer> = {}) => {
    const [l, b, r, t] = spriteRect({ anchor: placeAnchor(place), margin: 0.1, offset: [0, 0], ...more }, { width: 220, height: 120, pad: 10 }, 2000, 1000);
    const px = (n: number, size: number) => +(((n + 1) / 2) * size).toFixed(6);
    return { left: px(l, 2000), top: 1000 - px(t, 1000), right: 2000 - px(r, 2000), bottom: px(b, 1000) };
  };

  it('keeps the margin at the edges it is placed at, without counting the shadow\u2019s room', () => {
    expect(at('bottomRight')).toMatchObject({ right: 90, bottom: 90 });
    expect(at('topLeft')).toMatchObject({ left: 90, top: 90 });
    expect(at('center')).toEqual({ left: 890, right: 890, top: 440, bottom: 440 });
    expect(at('bottom')).toMatchObject({ left: 890, bottom: 90 });
    expect(at('center', { offset: [0.1, -0.1] })).toMatchObject({ left: 1090, top: 340 });
  });

  it('can stay in the picture that black bars leave', () => {
    // 4:1 in a 2:1 picture leaves its middle half.
    expect(at('bottomRight', { frame: 4 })).toMatchObject({ right: 90, bottom: 340 });
    const logo = { t: 0, length: 5, type: 'image', image: 'logo', size: 0.1, insideBars: true };
    const bars = { t: 0, length: 5, type: 'bars', aspect: 2.39 };
    const frames = (clips: any[]) => overlaysAt(make({ shots: [shot(5)], overlay: clips }), 1, WIDE).filter((l) => l.kind === 'sprite').map((l: any) => l.frame);
    expect(frames([logo, bars])).toEqual([2.39]);
    expect(frames([{ ...logo, insideBars: undefined }, bars])).toEqual([undefined]);
    expect(frames([logo])).toEqual([undefined]);
  });

  it('puts bars under the rest of their track, whichever came first', () => {
    const s = make({ shots: [shot(5)], overlay: [{ t: 0, length: 5, type: 'title', text: 'A', size: 0.1 }, { t: 1, length: 4, type: 'bars', aspect: 2.39 }, { t: 2, length: 3, type: 'solid' }] });
    expect(overlaysAt(s, 3, WIDE).map((layer) => layer.kind)).toEqual(['bars', 'sprite', 'solid']);
  });

  it('is only done again when what it draws changes, not as it fades', () => {
    const s = make({ shots: [shot(5)], overlay: [{ t: 0, length: 5, type: 'title', text: 'A', size: 0.1, fadeIn: 1 }] });
    const layer = (t: number) => overlaysAt(s, t, WIDE)[0] as SpriteLayer;
    const [half, full] = [layer(0.5), layer(2)];
    expect([half.opacity, full.opacity, half.key === full.key]).toEqual([0.5, 1, true]);
    (s.tracks[0] as any).clips[0].text = 'B';
    expect(layer(2).key).not.toBe(full.key);
  });

  it('wraps words at spaces, and keeps line breaks', () => {
    const wrap = (text: string) => wrapText(text, 10, (line) => line.length);
    expect(wrap('a long time ago')).toEqual(['a long', 'time ago']);
    expect(wrap('one\ntwo')).toEqual(['one', 'two']);
    expect(wrap('unbelievable fact')).toEqual(['unbelievable', 'fact']);
  });

  it('has nothing to wait for when no overlay draws words or images', () => {
    expect(loadOverlays(make({ shots: [shot(5)], overlay: [{ t: 0, length: 5, type: 'solid' }] }))).toBeNull();
  });

  it('gives added images names of their own', () => {
    expect(freeImageName('a.png', [])).toBe('a.png');
    expect(freeImageName('a.png', ['a.png', 'a 2.png'])).toBe('a 3.png');
  });
});
