/**
 * Colour files and saved looks: reading them, and keeping them in the browser.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const kept = new Map<string, any>();
jest.mock('idb-keyval', () => ({
  get: async (key: string) => kept.get(key),
  update: async (key: string, change: (old: any) => any) => { kept.set(key, change(kept.get(key))); },
}));

import { addLut, colorLut, loadLut, loadLuts, lutLabel, lutNames, parseCube } from '@engine/machinima/colorLuts';
import { deleteLook, renameLook, sameFilter, saveLook, savedLooks } from '@engine/machinima/savedLooks';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';
import { make, shot } from './fixtures';

/** A cube whose colours come from `f`, with red changing fastest. */
const cube = (size: number, f = (r: number, g: number, b: number) => [r, g, b], head = '') => {
  const lines = [`# made for a test`, `TITLE "Test look"`, head, `LUT_3D_SIZE ${size}`];
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) lines.push(f(r / (size - 1), g / (size - 1), b / (size - 1)).join(' '));
  return lines.join('\r\n');
};
const file = (name: string, text: string) => ({ name, text: async () => text }) as unknown as File;
/** The colour at a point of a cube. */
const at = ({ size, data }: { size: number; data: Float32Array }, r: number, g: number, b: number) => [...data.slice((r + g * size + b * size * size) * 3, (r + g * size + b * size * size) * 3 + 3)];

beforeEach(() => { kept.clear(); jest.spyOn(console, 'warn').mockImplementation(() => undefined); });

describe('reading a .cube file', () => {
  it('keeps the colours in order, red first', () => {
    const lut = parseCube(cube(3, (r, g, b) => [r, g * 0.5, 1 - b]));
    expect(lut.size).toBe(3);
    expect(at(lut, 2, 0, 0)).toEqual([1, 0, 1]);
    expect(at(lut, 0, 2, 1)).toEqual([0, 0.5, 0.5]);
  });

  it('turns three curves into a cube', () => {
    const lut = parseCube('LUT_1D_SIZE 3\n0 0 1\n0.25 0.5 0.5\n1 1 0\n');
    const last = lut.size - 1;
    expect(at(lut, last, 0, 0)).toEqual([1, 0, 1]);
    expect(at(lut, 0, last, last)).toEqual([0, 1, 0]);
    // 21/63 is a third of the way, on the first stretch of the red curve.
    expect(at(lut, 21, 0, 0)[0]).toBeCloseTo(0.25 * (2 / 3), 4);
  });

  it('cuts one for a wider range down to the colours of a picture', () => {
    const lut = parseCube(cube(5, (r, g, b) => [r, g, b], 'DOMAIN_MIN -1 -1 -1\nDOMAIN_MAX 3 3 3'));
    [0, 0.25, 0.5, 0.75, 1].forEach((v, i) => expect(at(lut, i, 0, 0)[0]).toBeCloseTo((v + 1) / 4, 5));
  });

  it('says what is wrong with one it cannot use', () => {
    expect(() => parseCube('hello there')).toThrow(/Line 1/);
    expect(() => parseCube('0 0 0')).toThrow(/how big/);
    expect(() => parseCube('LUT_3D_SIZE 2\n0 0 0')).toThrow('It should have 8 colours and has 1');
    expect(() => parseCube('LUT_3D_SIZE 500')).toThrow(/size/);
    expect(() => parseCube('LUT_1D_SIZE 2\nLUT_3D_SIZE 2')).toThrow(/both/);
    expect(() => parseCube(cube(2).replace('0 0 0', '0 x 0'))).toThrow(/Line/);
  });
});

describe('colour files in the browser', () => {
  it('are kept by file name, and there for the first frame of a take', async () => {
    expect(await addLut(file('Teal.cube', cube(2)))).toBe('Teal.cube');
    expect(await lutNames()).toEqual(['Teal.cube']);
    expect(lutLabel('Teal.cube')).toBe('Teal');
    expect(colorLut('Teal.cube')!.size).toBe(2);
    expect(loadLuts(make({ shots: [shot(2)], filter: { lut: 'Teal.cube' } }))).toBeNull();
    const missing = loadLuts(make({ shots: [shot(2)], filter: { lut: 'Gone.cube' } }));
    expect(missing).not.toBeNull();
    await missing;
    expect(await loadLut('Gone.cube')).toBe(false);
    expect(loadLuts(make({ shots: [shot(2)], filter: { lut: 'Gone.cube' } }))).toBeNull();
  });

  it('are refused with their name when they cannot be read', async () => {
    await expect(addLut(file('notes.cube', 'hello'))).rejects.toThrow(/notes\.cube/);
    expect(await lutNames()).toEqual([]);
  });
});

describe('saved looks', () => {
  it('are saved, renamed and deleted, as copies', async () => {
    const filter = { preset: 'noir' as const, adjust: { grain: 0.1 } };
    await saveLook(' Mine ', filter);
    filter.adjust.grain = 0.9;
    expect(await savedLooks()).toEqual([{ name: 'Mine', filter: { preset: 'noir', adjust: { grain: 0.1 } } }]);
    await saveLook('Also', { effect: 'fury_1' });
    await renameLook('Mine', 'Yours');
    expect((await savedLooks()).map((l) => l.name)).toEqual(['Also', 'Yours']);
    await deleteLook('Also');
    expect((await savedLooks()).map((l) => l.name)).toEqual(['Yours']);
  });

  it('leaves out one that this version cannot use', async () => {
    kept.set('machinima_looks', { Old: { preset: 'gone' }, Fine: { preset: 'warm' } });
    expect((await savedLooks()).map((l) => l.name)).toEqual(['Fine']);
  });

  it('knows a filter from its settings, whatever their order', () => {
    expect(sameFilter({ preset: 'noir', adjust: { grain: 1, fade: 0 } }, { adjust: { fade: 0, grain: 1 }, preset: 'noir' })).toBe(true);
    expect(sameFilter({ preset: 'noir' }, { preset: 'noir', amount: 0.5 })).toBe(false);
    expect(sameFilter(undefined, {})).toBe(true);
  });
});

describe('before and after', () => {
  it('shows while editing and in previews, and never in a take', () => {
    const director = MachinimaDirector as any;
    const was = { sequence: director.sequence, state: director.state };
    try {
      director.sequence = make({ shots: [shot(2)], filter: { preset: 'noir' } });
      for (const [state, split] of [['scrub', 0.3], ['preview', 0.3], ['playing', undefined], ['countdown', undefined]] as const) {
        director.state = state;
        MachinimaDirector.splitAt = 0.3;
        MachinimaDirector.compare = 'split';
        expect(MachinimaDirector.pictureNow()?.split).toBe(split);
        MachinimaDirector.compare = 'before';
        expect(MachinimaDirector.pictureNow() === null).toBe(split !== undefined);
      }
    } finally {
      MachinimaDirector.compare = null;
      Object.assign(director, was);
    }
  });
});
