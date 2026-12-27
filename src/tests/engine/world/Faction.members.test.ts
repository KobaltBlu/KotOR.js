/**
 * Which member of a faction a script is given, both games.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));

import { Faction } from '@engine/world/Faction';
import { GameState } from '@engine/runtime/GameState';

function faction(...members: object[]){
  const f = new Faction();
  const creatures = members.map((over: any) => ({
    faction: f, isPC: 0, levels: 1, max: 10, hp: 10, ac: 10, challengeRating: 1, sees: true,
    getTotalClassLevel(){ return this.levels; }, getMaxHP(){ return this.max; }, getHP(){ return this.hp; },
    getAC(){ return this.ac; }, isDead(){ return this.hp <= 0; }, hasLineOfSight(){ return this.sees; }, ...over,
  })) as any[];
  creatures.forEach((creature) => f.addMember(creature));
  return { f, creatures, at: (creature: any) => creatures.indexOf(creature) };
}

describe('faction averages', () => {
  const align = (...values: number[]) => faction(...values.map((value) => ({ getGoodEvil: () => value }))).f.getAverageGoodEvilAlignment();

  it('give an alignment constant: a lone member its own, a group good or evil', () => {
    expect([align(), align(40), align(41), align(60)]).toEqual([1, 3, 1, 2]);
    expect([align(50, 50), align(10, 10), align(10, 90), align(90, 90)]).toEqual([2, 3, 2, 2]);
  });

  it('give how the target feels about the members, from 0 to 100', () => {
    const feels = [100, 50, 5];
    const { f, creatures } = faction({}, {}, {});
    (GameState as any).FactionManager = { GetReputation: (_from: any, to: any) => feels[creatures.indexOf(to)] };
    expect(f.getAverageReputation({} as any)).toBe(51);
    expect(new Faction().getAverageReputation({} as any)).toBe(0);
  });

  it('give the last class of the last member, and no credits', () => {
    const { f } = faction({ classes: [{ id: 1 }] }, { classes: [{ id: 1 }] }, { classes: [{ id: 0 }, { id: 3 }] });
    expect([f.getMostFrequestClass(), f.getMemberGold()]).toEqual([3, 0]);
    expect(new Faction().getMostFrequestClass()).toBe(0);
  });
});

describe('faction members', () => {
  it('are weak or strong by level, the leader by challenge rating', () => {
    const { f, at } = faction({ levels: 3, challengeRating: 9 }, { levels: 1, challengeRating: 5 }, { levels: 8 }, { levels: 8 }, { levels: 1 });
    expect([at(f.getWeakestMember()), at(f.getStrongestMember()), at(f.getLeader())]).toEqual([1, 2, 0]);
  });

  it('are damaged by hit points lost, leaving out the dead', () => {
    const { f, at } = faction({ hp: 6 }, { max: 100, hp: 40 }, { hp: 9 }, { max: 500, hp: 0 });
    expect([at(f.getMostDamagedMember()), at(f.getLeastDamagedMember())]).toEqual([1, 2]);
  });

  it('have the worst and best armour class', () => {
    const { f, at } = faction({ ac: 12 }, { ac: 25 }, { ac: 10 });
    expect([at(f.getWorstACMember()), at(f.getBestACMember())]).toEqual([2, 1]);
  });

  it('must have a clear line to the creature asked about when that is wanted', () => {
    const { f, creatures, at } = faction({ levels: 5 }, { levels: 9, sees: false }, { levels: 7 });
    expect(at(f.getStrongestMember(creatures[0]))).toBe(2);
    expect(at(f.getStrongestMember())).toBe(1);
    const hidden = faction({ sees: false });
    expect(hidden.f.getWeakestMember(hidden.creatures[0])).toBeUndefined();
  });

  it('are listed as player characters or as everyone else', () => {
    const { f, at } = faction({}, { isPC: 1 }, {}, { isPC: 1 });
    expect([at(f.getFirstMember(true)), at(f.getNextMember(true)), at(f.getNextMember(true))]).toEqual([1, 3, -1]);
    expect([at(f.getFirstMember(false)), at(f.getNextMember(false)), at(f.getNextMember(false))]).toEqual([0, 2, -1]);
  });
});
