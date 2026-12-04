/**
 * A door cutting weapon (TSL plasma torch, item property 64) takes a door or
 * placeable's whole current HP on a hit, past its damage resistance. The
 * 101PER medbay door resists 100 of every damage type, so without this the
 * torch could never cut it open.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    TwoDAManager: { datatables: new Map() },
    PartyManager: { party: [] as any[], getCurrentPlayer: (): any => undefined },
    GameKey: 'TSL',
  },
}));

jest.mock('@engine/effects/EffectDamage', () => ({
  EffectDamage: class {
    ints: number[] = [];
    setCreator() {}
    setInt(i: number, v: number){ this.ints[i] = v; }
    getInt(i: number){ return this.ints[i] ?? -1; }
  },
}));

import { CombatAttackData } from '@engine/combat/CombatAttackData';
import { getDoorCuttingDamage, isDoorCuttingWeapon } from '@engine/combat/door-cutting';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { DamageType } from '@core/enums/combat/DamageType';
import { ModuleItemProperty } from '@core/enums/module/ModuleItemProperty';

const torch = {
  properties: [{ propertyName: ModuleItemProperty.Damage }, { propertyName: ModuleItemProperty.DoorCutting }],
  getDamageFlags: () => 1,
};
const baton = {
  properties: [{ propertyName: ModuleItemProperty.Damage }],
  getDamageFlags: () => 1,
};

function resistAll(amount: number){
  const ints = [0x3fff, amount, 0];
  return { type: GameEffectType.EffectDamageResistance, getInt: (i: number) => ints[i] };
}

function makeTarget(type: GameObjectType, hp = 45){
  return {
    objectType: GameObjectType.GameObject | type,
    currentHP: hp,
    plot: false,
    effects: [resistAll(100)],
    addEffect: jest.fn(),
  } as any;
}

function hit(weapon: any, target: any, damage = 6){
  const attack = new CombatAttackData();
  attack.attackWeapon = weapon;
  attack.damageList[DamageType.BLUDGEONING].setDamage(damage);
  attack.applyDamageEffectToCreature({} as any, target);
  const effect = target.addEffect.mock.calls[0][0];
  return effect.ints.slice(0, 15).filter((n: number) => n > 0).reduce((a: number, b: number) => a + b, 0);
}

describe('door cutting weapon', () => {
  it('knows the torch from its item property', () => {
    expect(isDoorCuttingWeapon(torch)).toBe(true);
    expect(isDoorCuttingWeapon(baton)).toBe(false);
    expect(isDoorCuttingWeapon(undefined)).toBe(false);
  });

  it('takes a resistant door\'s whole HP', () => {
    expect(hit(torch, makeTarget(GameObjectType.Door))).toBe(45);
  });

  it('takes a placeable\'s whole HP', () => {
    expect(hit(torch, makeTarget(GameObjectType.Placeable, 12))).toBe(12);
  });

  it('leaves the door\'s resistance to other weapons', () => {
    expect(hit(baton, makeTarget(GameObjectType.Door))).toBe(0);
  });

  it('does not apply to creatures', () => {
    expect(getDoorCuttingDamage(torch, makeTarget(GameObjectType.Creature))).toBeUndefined();
  });
});
