/**
 * How fast vitality and Force come back, and to whom.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { GameKey: 'KOTOR', PartyManager: { DisableHealthRegen: false, SwitchedPlayerNPC: -1 } },
}));

import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameState } from '@engine/runtime/GameState';
import { ExcitedDurationRow } from '@engine/combat/combatEngagement';
import { CreatureStatsService } from '@engine/module/creature/CreatureStatsService';
import { createTestRuntimeContext } from '@engine/runtime/context';

const K1_ROWS = [{ healthregen: 0, forceregen: 0 }, { healthregen: 0, forceregen: 1 }];
const TSL_VALUES = new Map<string, number>([
  ['timeperhp', 6], ['outofcombathpbase', 1], ['incombathpbase', 0], ['conmodbonus', 0.3], ['skillrankbonus', 0.1],
  ['fpregentime', 90], ['outofcombatfpbase', 1], ['incombatfpbase', 0.1], ['wismodbonus', 0], ['roomforcebonus', 0.075],
]);

function creature(game: 'k1' | 'k2', over: any = {}): any {
  const host: any = {
    maxHP: 100, hp: 40, maxFP: 90, currentForce: 0, temporaryForce: 0,
    con: 10, wis: 10, goodEvil: 50, currentForm: 0, featIds: [], effects: [], equipment: {}, area: {}, room: { forceRating: 0 },
    party: true, dead: false, hpRegenRemainder: 0, fpRegenRemainder: 0,
    combatData: { combatState: false }, combatStateReason: ExcitedDurationRow.None,
    isDead(){ return this.dead; }, isPartyMember(){ return this.party; },
    getHP(){ return this.hp; }, getOwnHP(){ return this.hp; }, getMaxHP(){ return this.maxHP; },
    getFP(){ return this.temporaryForce + this.currentForce; }, getMaxFP(){ return this.maxFP; },
    getCON(){ return this.con; }, getWIS(){ return this.wis; },
    getHasFeat(id: number){ return this.featIds.includes(id); },
    ...over,
  };
  const stats = new CreatureStatsService(host, createTestRuntimeContext({
    getGameKey: () => game,
    getSWRuleSet: () => (game === 'k2' ? { regenerationValues: TSL_VALUES } : { regenerations: K1_ROWS }),
  } as any));
  stats.setHP = (n = 0) => { host.hp = n; };
  host.run = (seconds: number) => { for(let i = 0; i < seconds * 20; i++) stats.updateRegen(0.05); };
  return host;
}
const fighting = { combatData: { combatState: true }, combatStateReason: ExcitedDurationRow.Damage };
const modifier = (type: GameEffectType, amount = 0) => ({ type, getInt: () => amount });

beforeEach(() => { (GameState.PartyManager as any).DisableHealthRegen = false; });

describe('regeneration in K1', () => {
  it('gives back a hundredth of the maximum Force each second out of combat, and no vitality', () => {
    const c = creature('k1', { maxFP: 130 });
    c.run(10);
    expect(c.currentForce).toBeGreaterThanOrEqual(12);
    expect(c.currentForce).toBeLessThanOrEqual(13);
    expect(c.hp).toBe(40);
  });

  it('gives back nothing in combat, except while the combat state comes from casting', () => {
    const c = creature('k1', fighting);
    c.run(10);
    expect(c.currentForce).toBe(0);
    c.combatStateReason = ExcitedDurationRow.SpellCast;
    c.run(10);
    expect(c.currentForce).toBeGreaterThanOrEqual(8);
  });

  it('is for the living party only', () => {
    const bystander = creature('k1', { party: false });
    const dead = creature('k1', { dead: true });
    bystander.run(10);
    dead.run(10);
    expect([bystander.currentForce, dead.currentForce]).toEqual([0, 0]);
  });

  it('stops at the maximum and leaves temporary Force points alone', () => {
    const c = creature('k1', { currentForce: 89, temporaryForce: 20 });
    c.run(10);
    expect([c.currentForce, c.temporaryForce]).toEqual([90, 20]);
  });
});

describe('regeneration in TSL', () => {
  it('gives a vitality point every six seconds, faster with Constitution', () => {
    const plain = creature('k2');
    const tough = creature('k2', { con: 14 });
    plain.run(60.5);
    tough.run(60.5);
    expect(plain.hp).toBe(50);
    expect(tough.hp).toBe(56);
  });

  it('fills the whole Force pool in ninety seconds out of combat, a tenth of that in it', () => {
    const calm = creature('k2');
    const fight = creature('k2', fighting);
    calm.run(30.5);
    fight.run(30.5);
    expect(calm.currentForce).toBe(30);
    expect(fight.currentForce).toBe(3);
  });

  it('restores no vitality in combat, and a frail character slowly loses it', () => {
    const plain = creature('k2', fighting);
    const frail = creature('k2', { ...fighting, con: 8, hp: 2 });
    plain.run(60);
    frail.run(60);
    expect(plain.hp).toBe(40);
    expect(frail.hp).toBe(1);
  });

  it('takes the feats, effects and forms into account', () => {
    const c = creature('k2', {
      featIds: [143, 196], currentForm: 265,
      effects: [modifier(GameEffectType.EffectVPRegenModifier), modifier(GameEffectType.EffectFPRegenModifier, 25)],
    });
    c.run(30.7);
    expect(c.currentForce).toBe(61); // 1 + 0.25 + 0.25 + 0.5 = 2 a second
    expect(c.hp).toBe(55); // (1 + 0.5) * 2 / 6 a second
  });

  it('needs a lightsaber for Niman to help in a fight; Force Affinity does not', () => {
    const saber = { RIGHTHAND: { isLightsaber: () => true } };
    const amount = (over: any) => { const c = creature('k2', { ...fighting, ...over }); c.run(100.5); return c.currentForce; };
    expect(amount({ currentForm: 263 })).toBe(10);
    expect(amount({ currentForm: 263, equipment: saber })).toBe(30);
    expect(amount({ currentForm: 267 })).toBe(60);
  });

  it('lets a room strong in the Force help the light side and hinder the dark', () => {
    const inRoom = (goodEvil: number) => { const c = creature('k2', { goodEvil, room: { forceRating: 50 } }); c.run(20.5); return c.currentForce; };
    expect([inRoom(80), inRoom(50), inRoom(20)]).toEqual([30, 20, 10]);
  });

  it('honours the script switch that turns vitality regeneration off', () => {
    (GameState.PartyManager as any).DisableHealthRegen = true;
    const c = creature('k2');
    c.run(30);
    expect(c.hp).toBe(40);
    expect(c.currentForce).toBeGreaterThan(0);
  });
});
