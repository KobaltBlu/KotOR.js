/**
 * What a Force power costs in TSL, and what Force Body asks for.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockState: any = { GameKey: 'TSL' };
jest.mock('@engine/runtime/GameState', () => ({ GameState: mockState }));

import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import { createTestRuntimeContext } from '@engine/runtime/context';
import { TalentSpell } from '@engine/talents/TalentSpell';

/** forceadjust.2da. */
const forceAdjustments = [
  [1.75, 0.5], [1.5, 0.7], [1.5, 0.8], [1.25, 0.85], [1.25, 0.9], [1, 1], [0.9, 1.25], [0.85, 1.25], [0.8, 1.5], [0.7, 1.5], [0.5, 1.75],
].map(([goodcost, evilcost]) => ({ goodcost, evilcost }));

function jedi(over: any = {}) {
  const host: any = {
    align: 50, cha: 10, fp: 100, hp: 100, room: { forceRating: 0 }, currentForm: 0, effects: [], feats: [], party: true, isPC: false, powers: [], equipment: {},
    getGoodEvil(){ return this.align; }, getCHA(){ return this.cha; }, getFP(){ return this.fp; }, getHP(){ return this.hp; },
    isPartyMember(){ return this.party; }, isDead: () => false,
    ...over,
  };
  host.classes = [{ getSpells: () => host.powers }];
  const stats = new CreatureStatsService(host, createTestRuntimeContext({ getSWRuleSet: () => ({ forceAdjustments }) } as any));
  host.getAdjustedForcePointCost = (s: any) => stats.getAdjustedForcePointCost(s);
  return stats;
}
const good = { forcepoints: 20, goodEvil: 'G' }, evil = { forcepoints: 20, goodEvil: 'E' }, plain = { forcepoints: 20, goodEvil: '-' };
const cost = (over: any, spell: any = evil) => jedi(over).getAdjustedForcePointCost(spell);
const forceBody = (level: number) => ({ type: GameEffectType.EffectForceBody, getInt: () => level });

beforeEach(() => { mockState.GameKey = 'TSL'; });

describe('TSL Force power cost', () => {
  it('follows alignment', () => {
    expect([cost({ align: 100 }), cost({ align: 100 }, good), cost({ align: 0 }, good), cost({ align: 100 }, plain)]).toEqual([35, 10, 35, 20]);
  });

  it('Charisma eases the penalty by 5% a point, never below the listed cost, and leaves discounts alone', () => {
    // 1.65 is just under that in single precision, and the fraction is dropped.
    expect(cost({ align: 100, cha: 14 })).toBe(32);
    expect(cost({ align: 100, cha: 12 })).toBe(34);
    expect(cost({ align: 100, cha: 60 })).toBe(20);
    expect(cost({ align: 100, cha: 6 })).toBe(35);
    expect(cost({ align: 100, cha: 18 }, good)).toBe(10);
  });

  it('a strong room helps the light side and hinders the dark side, for any power and anyone', () => {
    const room = { forceRating: 79 };
    expect([cost({ align: 60, room }, plain), cost({ align: 59, room }, plain), cost({ align: 50, room }, plain), cost({ align: 49, room }, plain)]).toEqual([17, 20, 20, 23]);
    expect(cost({ align: 0, room: { forceRating: -79 } }, plain)).toBe(17);
    expect(cost({ align: 100, room, party: false })).toBe(17);
  });

  it('never drops below 1, and a free power stays free', () => {
    expect(cost({ align: 100, room: { forceRating: 1000 } })).toBe(1);
    expect(cost({ align: 0, room: { forceRating: 100 } }, { forcepoints: 0, goodEvil: '-' })).toBe(0);
  });

  it('two Force forms add a fifth', () => {
    expect([265, 266, 267, 268].map((currentForm) => cost({ currentForm }, plain))).toEqual([20, 24, 20, 24]);
  });

  it('drops the fraction in both games', () => {
    expect(cost({ align: 90 }, good)).toBe(13);
    mockState.GameKey = 'KOTOR';
    expect(cost({ align: 90 }, good)).toBe(13);
  });

  it('K1 has none of this', () => {
    mockState.GameKey = 'KOTOR';
    expect(cost({ align: 100, cha: 18, room: { forceRating: 100 }, currentForm: 266 })).toBe(35);
  });
});

describe('TSL Force Body', () => {
  const power = Object.assign(new TalentSpell(9, false), { forcepoints: 20, goodEvil: '-', category: 0x1101, maxCR: 1 });
  const body = (hp: number, fp: number) => jedi({ hp, fp, effects: [forceBody(0)], powers: [power] });

  it('needs Force points for its half and vitality to spare', () => {
    expect(body(11, 10).canAffordSpell(power)).toBe(true);
    expect(body(10, 10).canAffordSpell(power)).toBe(false);
    expect(body(11, 9).canAffordSpell(power)).toBe(false);
  });

  it('a creature choosing for itself keeps more than 1 vitality', () => {
    expect(body(12, 10).getRandomTalent(0x1101)).toBe(power);
    expect(body(11, 10).getRandomTalent(0x1101)).toBeUndefined();
    expect(body(12, 10).getTalentBest(0x1101, 20)).toBe(power);
    expect(body(11, 10).getTalentBest(0x1101, 20)).toBeUndefined();
  });

  it('the higher levels take 40% and 30% from vitality', () => {
    const needs = (level: number) => jedi({ effects: [forceBody(level)] }).getForcePowerNeeds(plain);
    expect([needs(1), needs(2)]).toEqual([{ fp: 12, vitality: true }, { fp: 14, vitality: true }]);
    expect(jedi({ effects: [forceBody(1)] }).getForcePowerPrice(plain)).toEqual({ fp: 8, hp: 8 });
  });
});
