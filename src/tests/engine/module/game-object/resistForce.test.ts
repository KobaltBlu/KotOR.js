/**
 * ResistForce follows both games: only a Force power (UserType 1) can be
 * resisted, and only by a creature with Force resistance, which resists when
 * d20 + caster level is below it. Without resistance nothing is resisted.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

let resistance = 0;
jest.mock('@engine/effects/effectBonuses', () => ({
  getForceResistanceBonus: () => resistance,
}));
let d20 = 10;
jest.mock('@core/utility/Dice', () => ({
  Dice: { roll: () => d20 },
}));

jest.mock('@engine/combat/combatLog', () => ({ logForceResisted: jest.fn() }));

import { logForceResisted } from '@engine/combat/combatLog';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameObjectEffectService } from '@engine/module/game-object/GameObjectEffectService';
import { createTestRuntimeContext } from '@engine/runtime/context/createTestRuntimeContext';

const creature = (level: number): any => ({
  objectType: GameObjectType.Creature,
  effects: [],
  getTotalClassLevel: () => level,
});
const placeable = (): any => ({ objectType: GameObjectType.Placeable, effects: [] });

const forcePower = { userType: 1, inate: 3 };

function serviceFor(host: any, game: 'k1' | 'k2' = 'k1') {
  return new GameObjectEffectService(host, createTestRuntimeContext({ getGameKey: () => game }));
}

describe('resistForce', () => {
  beforeEach(() => { resistance = 0; d20 = 10; });

  it('never resists when the target has no Force resistance', () => {
    const target = creature(16);
    for (d20 = 1; d20 <= 20; d20++) {
      expect(serviceFor(target).resistForce(creature(16), forcePower)).toBe(0);
    }
  });

  it('gives 2 to a creature immune to the spell, or to all of them', () => {
    const immuneTo = (spell: number) => ({ ...creature(16), effects: [{ type: GameEffectType.EffectSpellImmunity, getInt: () => spell }] });
    expect(serviceFor(immuneTo(9)).resistForce(creature(16), { id: 9, userType: 1 })).toBe(2);
    expect(serviceFor(immuneTo(9)).resistForce(creature(16), { id: 10, userType: 1 })).toBe(0);
    expect(serviceFor(immuneTo(-1)).resistForce(creature(16), { id: 10, userType: 1 })).toBe(2);
    expect(serviceFor(immuneTo(-1)).resistForce(creature(16), { id: 10, userType: 3 })).toBe(2);
  });

  it('resists when d20 + caster level is below the resistance', () => {
    resistance = 30;
    d20 = 13; // 13 + 16 = 29 < 30
    expect(serviceFor(creature(16)).resistForce(creature(16), forcePower)).toBe(1);
    d20 = 14; // 14 + 16 = 30, not below
    expect(serviceFor(creature(16)).resistForce(creature(16), forcePower)).toBe(0);
  });

  it('reports a resisted power by its target and roll, and nothing otherwise', () => {
    resistance = 30;
    const target = creature(4);
    const caster = creature(16);
    jest.mocked(logForceResisted).mockClear();
    d20 = 14;
    serviceFor(target).resistForce(caster, forcePower);
    expect(logForceResisted).not.toHaveBeenCalled();
    d20 = 13;
    serviceFor(target).resistForce(caster, forcePower);
    expect(jest.mocked(logForceResisted).mock.calls).toEqual([[target, caster, { roll: 13, level: 16, resistance: 30 }]]);
  });

  it('uses twice the innate level minus one for a caster that is not a creature', () => {
    resistance = 10;
    d20 = 5; // 5 + (3 * 2 - 1) = 10, not below
    expect(serviceFor(creature(1)).resistForce(placeable(), forcePower)).toBe(0);
    d20 = 4;
    expect(serviceFor(creature(1)).resistForce(placeable(), forcePower)).toBe(1);
  });

  it('gives -1 for a spell that is not a Force power in K1', () => {
    resistance = 99;
    expect(serviceFor(creature(16)).resistForce(creature(16), { userType: 2 })).toBe(-1);
    expect(serviceFor(creature(16)).resistForce(creature(16), { userType: 3 })).toBe(-1);
  });

  it('gives 0 for UserType 2 and -1 for other types in TSL', () => {
    resistance = 99;
    expect(serviceFor(creature(16), 'k2').resistForce(creature(16), { userType: 2 })).toBe(0);
    expect(serviceFor(creature(16), 'k2').resistForce(creature(16), { userType: 4 })).toBe(-1);
  });

  it('gives 0 with no spell, no caster, or a target that is not a creature', () => {
    resistance = 99;
    expect(serviceFor(creature(16)).resistForce(creature(16), null)).toBe(0);
    expect(serviceFor(creature(16)).resistForce(undefined as any, forcePower)).toBe(0);
    expect(serviceFor(placeable()).resistForce(creature(16), forcePower)).toBe(0);
  });
});
