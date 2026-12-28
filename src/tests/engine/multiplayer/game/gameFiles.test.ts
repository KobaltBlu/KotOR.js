import { describe, expect, it } from '@jest/globals';
import { describeDifference, filesThatMatter, markOf, packNames, unpackNames, withMark } from '@engine/multiplayer/game/gameFiles';

const OURS = new Set(['appearance.2da', 'danm13_01a.wok']);
const matter = (...names: string[]) => filesThatMatter(names, (name) => OURS.has(name));

describe('the files players have to agree on', () => {
  it('are what a guest reads for themselves', () => {
    expect(matter('modules\\DANM13.rim', 'modules/danm13_s.rim', 'modules/danm13_mp.mod', 'modules/readme.txt')).toEqual(['modules/danm13.rim', 'modules/danm13_s.rim']);
    expect(matter('override/P_Carth.utc', 'override/800x600map.tga', 'override/n_carth.mdl', 'override/k_swg_hk47upg01.ncs')).toEqual(['override/p_carth.utc']);
  });

  it('leave out what mods add for areas of their own', () => {
    expect(matter('override/koq201.lyt', 'override/koq201_01a.wok', 'override/danm13_01a.wok', 'override/heads_mine.2da', 'override/appearance.2da'))
      .toEqual(['override/appearance.2da', 'override/danm13_01a.wok']);
  });
});

describe('the difference between two players', () => {
  const base = ['modules/danm13.rim', 'modules/danm13_s.rim'];

  it('is none when only one of them has an area', () => {
    expect(describeDifference(base, [...base, 'modules/ke_city.mod'])).toBe('');
    expect(describeDifference([...base, 'modules/ke_city.mod', 'modules/ke_city_s.rim'], base)).toBe('');
  });

  it('is named, for the guest to act on', () => {
    expect(describeDifference([...base, 'modules/danm13.mod'], [...base, 'override/appearance.2da'])).toBe("You don't have danm13.mod. The host doesn't have appearance.2da.");
    expect(describeDifference(base, [...base, ...[1, 2, 3, 4, 5].map((n) => `override/c${n}.utc`)])).toBe("The host doesn't have c1.utc, c2.utc, c3.utc and 2 more.");
  });

  it('is also in what the files hold', () => {
    const [mine, theirs] = [1, 2].map((n) => [...base, withMark('modules/danm13.mod', markOf(new Uint8Array([n])))]);
    expect(describeDifference(mine, theirs)).toBe('You have another version of danm13.mod.');
    expect(describeDifference(mine, mine)).toBe('');
    // One that could not be read is no reason to turn someone away.
    expect(describeDifference(mine, [...base, 'modules/danm13.mod'])).toBe('');
    expect(describeDifference(mine, base)).toBe("You don't have danm13.mod.");
  });

  it('is still known when there are too many files to name', () => {
    const many = Array.from({ length: 20000 }, (_, i) => `override/creature${i}.utc`);
    expect(packNames(many).length).toBeLessThan(100);
    expect(describeDifference(many, unpackNames(packNames(many)))).toBe('');
    expect(describeDifference(many, unpackNames(packNames(many.slice(1))))).not.toBe('');
    expect(describeDifference(many, base)).not.toBe('');
    expect(describeDifference(base, unpackNames(packNames(many)))).not.toBe('');
  });
});
