/**
 * What scripts may order a creature to do with its feats and weapons.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { useFeatForScript } from '@engine/combat/scriptedFeat';
import { isWeaponEffective } from '@engine/combat/weaponChoice';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';

const MELEE = 0x1104;
const state = GameState as any;

beforeEach(() => {
  Object.assign(state, {
    GameKey: GameEngineType.KOTOR,
    PartyManager: { party: [] },
    TalentFeat: class { constructor(public id: number){} },
    SWRuleSet: { racialTypeCount: 7, feats: [] },
  });
});

describe('a feat ordered by a script', () => {
  const target: any = {};
  const creature = (...known: number[]): any => ({ getHasFeat: (id: number) => known.includes(id), attackCreature: jest.fn() });

  beforeEach(() => {
    const { feats } = state.SWRuleSet;
    feats[8] = { id: 8, category: MELEE, successor: 17 };
    feats[17] = { id: 17, category: MELEE, successor: 83 };
    feats[83] = { id: 83, category: MELEE, successor: -1 };
    feats[4] = { id: 4, category: 0, successor: -1 };
    feats[220] = { id: 220, category: 0, successor: -1 };
  });

  it('uses the best rank the creature knows', () => {
    const fighter = creature(8, 17);
    useFeatForScript(fighter, 8, target);
    expect(fighter.attackCreature).toHaveBeenCalledWith(target, expect.objectContaining({ id: 17 }));
  });

  it('does nothing for a feat it lacks, or one that is no attack', () => {
    const fighter = creature(4);
    useFeatForScript(fighter, 8, target);
    useFeatForScript(fighter, 4, target);
    expect(fighter.attackCreature).not.toHaveBeenCalled();
  });

  it('counts Shield Breaker as an attack in TSL', () => {
    const fighter = creature(220);
    useFeatForScript(fighter, 220, target);
    expect(fighter.attackCreature).not.toHaveBeenCalled();
    state.GameKey = GameEngineType.TSL;
    useFeatForScript(fighter, 220, target);
    expect(fighter.attackCreature).toHaveBeenCalledTimes(1);
  });
});

describe('whether a weapon can hurt', () => {
  const SLASHING = 4;
  const sword = (): any => ({
    properties: [], getWeaponWield: () => 2,
    baseItem: { weaponType: 4, numDice: 1, dieToRoll: 8, damageFlags: SLASHING },
  });
  const holder = (equipment: any): any => ({
    equipment, effects: [], classes: [], combatData: {}, getSTR: () => 10, getHasFeat: () => false,
  });
  const immune: any = {
    effects: [{
      type: GameEffectType.EffectDamageImmunityIncrease, applied: true, getInt: (i: number) => [SLASHING, 100][i] ?? 0,
    }],
  };

  it('can against someone unprotected, or no one in particular', () => {
    const fighter = holder({ RIGHTHAND: sword() });
    expect(isWeaponEffective(fighter, { effects: [] } as any, false)).toBe(true);
    expect(isWeaponEffective(fighter, undefined, false)).toBe(true);
  });

  it("can't against plot targets or full immunity", () => {
    const fighter = holder({ RIGHTHAND: sword() });
    expect(isWeaponEffective(fighter, { effects: [], plot: true } as any, false)).toBe(false);
    expect(isWeaponEffective(fighter, immune, false)).toBe(false);
  });

  it('looks at the off hand when asked to', () => {
    const club = sword();
    club.baseItem.damageFlags = 1;
    const fighter = holder({ RIGHTHAND: sword(), LEFTHAND: club });
    expect(isWeaponEffective(fighter, immune, true)).toBe(true);
    expect(isWeaponEffective(fighter, immune, false)).toBe(false);
  });
});
