/**
 * TSL feats that do something to the target of a hit beside damage.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockState: any = { SWRuleSet: { racialTypeCount: 26 } };
const mockImmune = jest.fn((..._args: any[]) => false);
jest.mock('@engine/runtime/GameState', () => ({ GameState: mockState }));
jest.mock('@engine/effects/hasteSlow', () => ({ hasImmunityType: (...a: any[]) => mockImmune(...a) }));

import { AttackResult } from '@core/enums/combat/AttackResult';
import { CombatFeatType as F } from '@core/enums/combat/CombatFeatType';
import { DamageType } from '@core/enums/combat/DamageType';
import { WeaponWield } from '@core/enums/combat/WeaponWield';
import { GameEffectType as T } from '@core/enums/effects/GameEffectType';
import { GameEffectSetStateType as State } from '@core/enums/effects/GameEffectSetStateType';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { createWeaponFeatEffects, type FeatHit } from '@engine/combat/weaponFeatEffects';

function fakeEffect(name: string){
  return class {
    type = (T as any)[name]; ints: number[] = []; duration = 0; unmitigated?: number[];
    setInt(i: number, v: number){ this.ints[i] = v; }
    setCreator(){}
    setSubType(){}
    setDuration(d: number){ this.duration = d; }
    setDurationType(){}
    setUnmitigated(...a: number[]){ this.unmitigated = a; }
  };
}

let feats: number[];
let target: any;
let random: any;
const attacker: any = {
  getHasFeat: (id: number) => feats.includes(id), getTotalClassLevel: () => 12, getSTR: () => 16, getDEX: () => 19,
};
const blow = (over: Partial<FeatHit> = {}) => createWeaponFeatEffects(attacker, target, {
  result: AttackResult.HIT_SUCCESSFUL, attackType: 1, wield: WeaponWield.ONE_HANDED_SWORD, ranged: false,
  featId: 0, stateApplied: false, ...over,
}) as { effects: any[]; state?: number };
const kinds = (r: { effects: any[] }) => r.effects.map((e) => e.type);
const CRIT = { result: AttackResult.CRITICAL_HIT };
const FISTS = { attackType: 7, wield: 0 };
const PISTOL = { ranged: true, wield: WeaponWield.BLASTER_PISTOL };

beforeEach(() => {
  feats = [];
  mockState.GameKey = GameEngineType.TSL;
  mockState.GameEffectFactory = new Proxy({}, { get: (_, name: string) => fakeEffect(name) });
  mockImmune.mockReturnValue(false);
  target = { fortitudeSave: jest.fn(() => false) };
  random = jest.spyOn(Math, 'random').mockReturnValue(0);
});
afterEach(() => jest.restoreAllMocks());

describe('createWeaponFeatEffects', () => {
  it.each([F.POWER_ATTACK, F.IMPROVED_POWER_ATTACK, F.MASTER_POWER_ATTACK])('feat %i throws the target down on a critical hit', (featId) => {
    const hit = blow({ featId, ...CRIT });
    expect(kinds(hit)).toEqual([T.EffectForcePushed]);
    expect(hit.state).toBe(State.KNOCKDOWN);
    expect(target.fortitudeSave).toHaveBeenCalledWith(12 + 2 * 3, 0, attacker);
  });

  it.each([F.POWER_BLAST, F.IMPROVED_POWER_BLAST, F.MASTER_POWER_BLAST])('feat %i does so by Dexterity', (featId) => {
    expect(kinds(blow({ featId, ...CRIT, ...PISTOL }))).toEqual([T.EffectForcePushed]);
    expect(target.fortitudeSave).toHaveBeenCalledWith(12 + 2 * 4, 0, attacker);
  });

  it('needs a critical hit and a failed save', () => {
    expect(blow({ featId: F.POWER_ATTACK }).effects).toEqual([]);
    expect(target.fortitudeSave).not.toHaveBeenCalled();
    target.fortitudeSave.mockReturnValue(true);
    expect(blow({ featId: F.POWER_ATTACK, ...CRIT })).toEqual({ effects: [], state: undefined });
  });

  it('does nothing in the first game', () => {
    mockState.GameKey = GameEngineType.KOTOR;
    feats = [F.ECHANI_STRIKE_III, F.GRAVITONIC_STRIKE];
    expect(blow({ featId: F.POWER_ATTACK, ...CRIT, ...FISTS }).effects).toEqual([]);
  });

  it('adds electricity to bare-handed blows, a die per rank, and may slow', () => {
    feats = [F.REPULSOR_STRIKE, F.ELECTRICAL_STRIKE];
    const [damage, slow] = blow(FISTS).effects;
    expect(damage.unmitigated).toEqual([DamageType.ELECTRICAL, 2]);
    expect([slow.type, slow.ints[0], slow.duration]).toEqual([T.EffectMovementSpeedDecrease, 50, 6]);
    expect(target.fortitudeSave).toHaveBeenCalledWith(27, 0, attacker);
  });

  it('slows by 10, 15 and 20 in a hundred, and never the immune', () => {
    for(const [feat, chance] of [[F.REPULSOR_STRIKE, 10], [F.ELECTRICAL_STRIKE, 15], [F.GRAVITONIC_STRIKE, 20]]){
      feats = [feat];
      random.mockReturnValue((chance - 0.5) / 100);
      expect(kinds(blow(FISTS))).toContain(T.EffectMovementSpeedDecrease);
      random.mockReturnValue(chance / 100);
      expect(kinds(blow(FISTS))).toEqual([T.EffectDamage]);
    }
    random.mockReturnValue(0);
    mockImmune.mockReturnValue(true);
    expect(kinds(blow(FISTS))).toEqual([T.EffectDamage]);
  });

  it('leaves weapons and claws out of the bare-handed feats', () => {
    feats = [F.GRAVITONIC_STRIKE, F.ECHANI_STRIKE_III];
    expect(blow({ attackType: 1 }).effects).toEqual([]);
    expect(blow({ attackType: 3 }).effects).toEqual([]);
  });

  it('knocks down with Echani Strike unless the attack already put the target in a state', () => {
    feats = [F.ECHANI_STRIKE_I];
    expect(kinds(blow(FISTS))).toEqual([T.EffectForcePushed]);
    expect(blow({ ...FISTS, stateApplied: true }).effects).toEqual([]);
    expect(kinds(blow({ ...FISTS, ...CRIT, featId: F.POWER_ATTACK }))).toEqual([T.EffectForcePushed]);
    random.mockReturnValue(0.1);
    expect(blow(FISTS).effects).toEqual([]);
  });

  it('takes shields down with Shield Breaker, without a save', () => {
    const hit = blow({ ...FISTS, featId: F.SHIELD_BREAKER });
    expect(kinds(hit)).toEqual([T.EffectVisualEffect, T.EffectDestroyShields]);
    expect(hit.effects[0].ints[0]).toBe(8001);
    expect(target.fortitudeSave).not.toHaveBeenCalled();
  });

  it('assassinates with a blaster on a fifth of the critical hits', () => {
    feats = [F.ASSASSIN_PROTOCOL_I, F.ASSASSIN_PROTOCOL_II];
    const [kill] = blow({ ...PISTOL, ...CRIT }).effects;
    expect([kill.type, kill.ints[0]]).toEqual([T.EffectAssassinate, 2]);
    expect(target.fortitudeSave).toHaveBeenCalledWith(22, 0, attacker);
    expect(blow(PISTOL).effects).toEqual([]);
    expect(blow({ ...PISTOL, ...CRIT, wield: WeaponWield.BLASTER_HEAVY }).effects).toEqual([]);
    random.mockReturnValue(0.2);
    expect(blow({ ...PISTOL, ...CRIT }).effects).toEqual([]);
  });
});
