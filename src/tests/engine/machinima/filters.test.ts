import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { FILTER_CONTROLS, FILTER_PRESETS, FILTER_PRESET_IDS, checkFilter, filterAt, filterEffects, filterLook, filterLuts, filterName, isPlainLook } from '@engine/machinima/filters';
import { findGameEffect, gameEffectRow, gameEffects } from '@engine/machinima/gameEffects';
import { validateSequence, type MachinimaSequence } from '@engine/machinima/MachinimaSequence';
import { setTrack } from '@engine/machinima/tracks';
import { make, shot, trackOf } from './fixtures';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';
import { VideoEffect } from '@engine/render/VideoEffect';
import { GameState } from '@engine/runtime/GameState';

/** Ten seconds with these filter clips, and what else is given. */
const film = (clips: any[] = [], patch: Partial<MachinimaSequence> = {}) => make({ shots: [shot(10)], effects: clips, ...patch } as any);
const clip = (t: number, length: number, filter: any, fades = {}) => ({ t, length, type: 'filter', filter, ...fades });

/** Rows as the games ship them (TSL's columns; K1 has the first three). */
const row = (label: string, columns: Record<string, string>) => VideoEffect.From2DA({ __rowlabel: '0', label: `VIDEO_EFFECT_${label}`, ...columns });
const grade = (saturation: string, r: string, g: string, b: string) => ({ enablesaturation: '1', enablescannoise: '1', saturation, modulationred: r, modulationgreen: g, modulationblue: b });
const TSL = [
  row('SECURITY_CAMERA', grade('0.15', '1', '1.4', '2')),
  row('FREELOOK_T3M4', grade('0.15', '1', '1.4', '2')),
  row('FREELOOK_HK47', grade('0.2', '2.4', '0.4', '0.4')),
  row('CLAIRVOYANCE', { enableclairvoyance: '1' }),
  row('FORCESIGHT', { enableclairvoyancefull: '1', enableforcesight: '1' }),
  row('CLAIRVOYANCEFULL', { enableclairvoyancefull: '1' }),
  row('FURY_1', { enablefury: '1' }), row('FURY_2', { enablefury: '2' }), row('FURY_3', { enablefury: '3' }),
];

describe('a filter', () => {
  it('starts from its preset, takes its sliders, and scales by strength', () => {
    const look = filterLook({ preset: 'noir', adjust: { grain: 0 }, amount: 0.5 });
    expect(look.values).toMatchObject({ saturation: -0.5, vignette: 0.3, grain: 0 });
    expect(isPlainLook(filterLook({ preset: 'noir', amount: 0 }))).toBe(true);
    expect(isPlainLook(filterLook(undefined))).toBe(true);
    expect(isPlainLook(filterLook({ effect: 'fury_1' }))).toBe(false);
    expect(isPlainLook(filterLook({ adjust: { halation: 0.5 } }))).toBe(false);
  });

  it('has presets that pass its own check', () => {
    for (const id of FILTER_PRESET_IDS) {
      const errors: string[] = [];
      checkFilter({ preset: id, adjust: FILTER_PRESETS[id].adjust }, id, errors);
      expect(errors).toEqual([]);
    }
    expect(Object.values(FILTER_CONTROLS).every((c) => c.min <= 0 && c.max > 0)).toBe(true);
  });

  it('is checked with the sequence and in clips', () => {
    const { errors } = validateSequence({
      name: 'x', filter: { preset: 'nope', amount: 2, adjust: { exposure: 9, wobble: 1, color: [1, 2] } },
      tracks: [{ kind: 'effects', clips: [clip(0, 1, 3)] }], options: { recordClean: 'yes' },
    });
    expect(errors).toEqual(expect.arrayContaining([
      expect.stringContaining('filter.preset must be one of'), 'filter.amount must be from 0 to 1', 'filter.adjust.exposure must be from -2 to 2',
      'filter.adjust.wobble is not a filter control', 'filter.adjust.color must be [r, g, b]', 'tracks[0].clips[0].filter must be an object', 'options.recordClean must be true or false',
    ]));
  });
});

describe('a colour file in a filter', () => {
  it('shows at the filter\u2019s strength times its own', () => {
    expect(filterLook({ lut: 'Teal.cube', lutAmount: 0.5, amount: 0.5 }).luts).toEqual([{ name: 'Teal.cube', amount: 0.25 }]);
    expect(isPlainLook(filterLook({ lut: 'Teal.cube' }))).toBe(false);
    expect(filterLook({ lut: 'Teal.cube', lutAmount: 0 }).luts).toEqual([]);
  });

  it('gives way to another over a fade, and stays the same between two filters that share it', () => {
    const s = film([clip(2, 4, { lut: 'B.cube' }, { fadeIn: 2 })], { filter: { lut: 'A.cube' } });
    expect(filterAt(s, 1).luts).toEqual([{ name: 'A.cube', amount: 1 }]);
    expect(filterAt(s, 2.5).luts.map((l) => l.name)).toEqual(['A.cube', 'B.cube']);
    expect(filterAt(s, 2.5).luts.reduce((sum, l) => sum + l.amount, 0)).toBeCloseTo(1);
    expect(filterAt(s, 5).luts).toEqual([{ name: 'B.cube', amount: 1 }]);
    const shared = film([clip(2, 4, { lut: 'A.cube' }, { fadeIn: 2 })], { filter: { lut: 'A.cube' } });
    expect(filterAt(shared, 3).luts).toEqual([{ name: 'A.cube', amount: 1 }]);
    expect(filterLuts(s)).toEqual(['A.cube', 'B.cube']);
  });

  it('is named and checked', () => {
    expect(filterName({ preset: 'noir', lut: 'Teal.cube' })).toBe('Noir + Teal');
    const errors: string[] = [];
    checkFilter({ lut: ' ', lutAmount: 2 }, 'filter', errors);
    expect(errors).toHaveLength(2);
  });
});

describe('the filter at a time', () => {
  it('eases to a clip\u2019s filter and back to the sequence\u2019s own', () => {
    const s = film([clip(2, 4, { adjust: { exposure: 1 } }, { fadeIn: 2, fadeOut: 1 })], { filter: { adjust: { saturation: -1 } } });
    expect(filterAt(s, 1.9).values).toMatchObject({ saturation: -1, exposure: 0 });
    expect(filterAt(s, 3).values.exposure).toBeCloseTo(0.5);
    expect(filterAt(s, 3).values.saturation).toBeCloseTo(-0.5);
    expect(filterAt(s, 4.5).values).toMatchObject({ saturation: 0, exposure: 1 });
    expect(filterAt(s, 5.5).values.exposure).toBeCloseTo(0.5);
    expect(filterAt(s, 6).values).toMatchObject({ saturation: -1, exposure: 0 });
  });

  it('lays a higher track over a lower one, and skips a muted one', () => {
    const s = film([clip(0, 10, { adjust: { exposure: 1 } })]);
    s.tracks.push({ id: 'low', kind: 'effects', clips: [clip(0, 10, { adjust: { exposure: -1 } }) as any] });
    expect(filterAt(s, 5).values.exposure).toBe(1);
    setTrack(trackOf(s, 'effects'), { muted: true });
    expect(filterAt(s, 5).values.exposure).toBe(-1);
  });

  it('stays through the tail when it lasts to the end', () => {
    expect(filterAt(film([clip(5, 5, { adjust: { exposure: 1 } })]), 10).values.exposure).toBe(1);
    expect(filterAt(film([clip(5, 4, { adjust: { exposure: 1 } })]), 9).values.exposure).toBe(0);
  });

  it('hands over between two game effects through none', () => {
    const s = film([clip(0, 10, { effect: 'fury_3' }, { fadeIn: 2 })], { filter: { effect: 'fury_1' } });
    expect(filterAt(s, 0.5)).toMatchObject({ effect: 'fury_1' });
    expect(filterAt(s, 1).effectAmount).toBeCloseTo(0);
    expect(filterAt(s, 2)).toMatchObject({ effect: 'fury_3', effectAmount: 1 });
    expect(filterEffects(s)).toEqual(['fury_1', 'fury_3']);
  });
});

describe('the game\u2019s own effects', () => {
  it('lists each look once, then the engine\u2019s own two', () => {
    const list = gameEffects(TSL);
    expect(list.map((e) => e.id)).toEqual(['security_camera', 'freelook_hk47', 'clairvoyance', 'forcesight', 'fury_1', 'fury_2', 'fury_3', 'speed_blur', 'overbrighten']);
    expect(findGameEffect(list, 'freelook_t3m4')?.id).toBe('security_camera');
    // Clairvoyance and full clairvoyance look the same.
    expect(findGameEffect(list, 'clairvoyancefull')?.id).toBe('clairvoyance');
    expect(findGameEffect(list, 'forcesight')?.blends).toBe(false);
    expect(gameEffectRow(TSL, 'FURY_2')?.furyLevel).toBe(2);
  });

  it('offers only what the game\u2019s table has, and rows a mod adds', () => {
    const list = gameEffects([...TSL.slice(0, 3), row('MY_MOD', grade('0.5', '1', '1', '1'))]);
    expect(findGameEffect(list, 'fury_1')).toBeUndefined();
    expect(findGameEffect(list, 'my_mod')?.label).toBe('My mod');
  });
});

describe('the filter the renderer is given', () => {
  let old: any;
  beforeEach(() => {
    old = GameState.VideoEffectManager;
    (GameState as any).VideoEffectManager = { videoEffects: TSL };
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    MachinimaDirector.stop();
    MachinimaDirector.liveFilter = false;
    MachinimaDirector.sequence = null;
    (GameState as any).VideoEffectManager = old;
    jest.restoreAllMocks();
  });

  it('is nothing while the game is just played, and shows in the studio, scrubs and previews', () => {
    MachinimaDirector.load(film([], { filter: { effect: 'fury_2', amount: 0.4 } }));
    expect(MachinimaDirector.pictureNow()).toBeNull();
    MachinimaDirector.liveFilter = true;
    expect(MachinimaDirector.pictureNow()).toMatchObject({ effectAmount: 0.4, videoEffect: { furyLevel: 2 }, speedBlur: false });
    MachinimaDirector.liveFilter = false;
    MachinimaDirector.scrub(3);
    expect(MachinimaDirector.pictureNow()).toMatchObject({ time: 3 });
    MachinimaDirector.stop();
    expect(MachinimaDirector.pictureNow()).toBeNull();
  });

  it('is left out of a clean take, and is back after it', () => {
    MachinimaDirector.load(film([], { filter: { preset: 'noir' }, options: { recordClean: true, countdown: 0 } }));
    MachinimaDirector.liveFilter = true;
    void MachinimaDirector.play({ record: false });
    expect(MachinimaDirector.state).toBe('playing');
    expect(MachinimaDirector.pictureNow()).toBeNull();
    MachinimaDirector.stop();
    expect(MachinimaDirector.pictureNow()).not.toBeNull();
    void MachinimaDirector.preview();
    expect(MachinimaDirector.pictureNow()).not.toBeNull();
  });
});
