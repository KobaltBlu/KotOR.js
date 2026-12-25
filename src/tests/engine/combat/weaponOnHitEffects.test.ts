/**
 * Stun batons, poisoned blades and the like: what a hit does beside damage.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockTables: Record<string, any> = {
  iprp_onhit: { rows: Array.from({ length: 12 }, (_, i) => ({ param1resref: i < 6 ? '1' : '****' })) },
  iprp_onhitdur: { rows: [{ effectchance: '25', durationrounds: '2' }, { effectchance: '100', durationrounds: '4' }] },
  iprp_onhitdc: { rows: [{ value: '10' }, { value: '14' }] },
};
const mockState: any = {
  SWRuleSet: { racialTypeCount: 26, costTables: { 25: { name: 'IPRP_ONHITDC' } } },
  TwoDAManager: { datatables: { get: (name: string) => mockTables[name] } },
};
const mockImmune = jest.fn((..._args: any[]) => false);
jest.mock('@engine/runtime/GameState', () => ({ GameState: mockState }));
jest.mock('@engine/effects/setStateEffect', () => ({ isSetStateImmune: (...a: any[]) => mockImmune(...a) }));
jest.mock('@engine/effects/hasteSlow', () => ({ hasImmunityType: () => false }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameEffectType as T } from '@core/enums/effects/GameEffectType';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';
import { OnHitType, createWeaponOnHitEffects } from '@engine/combat/weaponOnHitEffects';

function fakeEffect(name: string){
  return class {
    type = (T as any)[name]; ints: number[] = []; duration = 0; durationType: any; creator: any;
    constructor(public effect1?: any, public effect2?: any){}
    setInt(i: number, v: number){ this.ints[i] = v; }
    setCreator(c: any){ this.creator = c; }
    setDuration(d: number){ this.duration = d; }
    setDurationType(d: any){ this.durationType = d; }
  };
}
const flat = (e: any): any[] => (e.type === T.EffectLink ? [...flat(e.effect1), ...flat(e.effect2)] : [e]);

const attacker: any = { name: 'attacker' };
let target: any;
let roll: any;

beforeEach(() => {
  mockState.GameKey = GameEngineType.KOTOR;
  mockState.GameEffectFactory = new Proxy({}, { get: (_, name: string) => fakeEffect(name) });
  mockImmune.mockReturnValue(false);
  target = {
    fortitudeSave: jest.fn(() => false), reflexSave: jest.fn(() => false), willSave: jest.fn(() => false), getRace: () => 6,
  };
  roll = jest.spyOn(Math, 'random').mockReturnValue(0);
});
afterEach(() => jest.restoreAllMocks());

const weapon = (subType: number, param1Value = 0, costValue = 1): any => ({
  properties: [{ subType, param1Value, costValue, is: (p: number) => p === ModuleItemProperty.OnHit, isUseable: () => true }],
});
const hit = (w: any) => createWeaponOnHitEffects(attacker, target, w).flatMap(flat) as any[];

describe('createWeaponOnHitEffects', () => {
  it('does nothing without a weapon or an on-hit property', () => {
    expect(hit(undefined)).toEqual([]);
    expect(hit({ properties: [] })).toEqual([]);
  });

  it('stuns after a failed Will save: 6 seconds a round in K1, 3 in TSL', () => {
    const [stun] = hit(weapon(OnHitType.STUN, 1));
    expect(target.willSave).toHaveBeenCalledWith(14, 10, attacker);
    expect(stun.type).toBe(T.EffectSetState);
    expect(stun.ints[0]).toBe(4);
    expect(stun.durationType).toBe(GameEffectDurationType.TEMPORARY);
    expect(stun.duration).toBe(24);
    mockState.GameKey = GameEngineType.TSL;
    expect(hit(weapon(OnHitType.STUN, 1))[0].duration).toBe(12);
  });

  it('does nothing when the target saves or is immune', () => {
    target.willSave.mockReturnValue(true);
    expect(hit(weapon(OnHitType.STUN, 1))).toEqual([]);
    target.willSave.mockReturnValue(false);
    mockImmune.mockReturnValue(true);
    expect(hit(weapon(OnHitType.STUN, 1))).toEqual([]);
  });

  it('takes the chance from the duration table', () => {
    roll.mockReturnValue(0.24);
    expect(hit(weapon(OnHitType.STUN, 0))).not.toEqual([]);
    roll.mockReturnValue(0.25);
    expect(hit(weapon(OnHitType.STUN, 0))).toEqual([]);
    expect(target.willSave).toHaveBeenCalledTimes(1);
  });

  it('poisons without a save of its own', () => {
    const [poison] = hit(weapon(OnHitType.POISON, 3));
    expect(poison.type).toBe(T.EffectPoison);
    expect(poison.ints[0]).toBe(3);
    expect(target.fortitudeSave).not.toHaveBeenCalled();
  });

  it('drains one point of an ability for 30 seconds after a failed Reflex save', () => {
    const drain = hit(weapon(OnHitType.ABILITY_DAMAGE, 1)).find((e) => e.type === T.EffectAbilityDecrease);
    expect(drain.ints).toEqual([1, 1]);
    expect(drain.duration).toBe(30);
    expect(target.reflexSave).toHaveBeenCalled();
  });

  it('kills outright with instant death, and never slays by alignment', () => {
    expect(hit(weapon(OnHitType.INSTANT_DEATH)).map((e) => e.type)).toEqual([T.EffectDeath]);
    expect(hit(weapon(OnHitType.SLAY_ALIGNMENT, 1))).toEqual([]);
  });

  it('knocks down only in TSL', () => {
    expect(hit(weapon(OnHitType.KNOCKDOWN))).toEqual([]);
    mockState.GameKey = GameEngineType.TSL;
    expect(hit(weapon(OnHitType.KNOCKDOWN)).map((e) => e.type)).toEqual([T.EffectForcePushed]);
  });
});
