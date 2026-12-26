/**
 * What a melee swing sounds like when it reaches its target, both games.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { playHitSounds } from '@engine/combat/hitSounds';
import { AttackResult } from '@core/enums/combat/AttackResult';
import { WeaponWield } from '@core/enums/combat/WeaponWield';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { SSFType } from '@core/enums/resource/SSFType';
import { GameState } from '@engine/runtime/GameState';
import { SWWeaponSound } from '@engine/rules/SWWeaponSound';

/** A weaponsounds.2da row whose sounds are named after the row and the column. */
const sounds = (name: string) => {
  const row: Record<string, string> = { label: name };
  for(const column of ['cloth', 'leather', 'armor', 'forcefield', 'metal', 'wood', 'stone', 'parry']){
    row[`${column}0`] = row[`${column}1`] = `${name}_${column}`;
  }
  return SWWeaponSound.From2DA(row);
};
const rows = [sounds('unarmed'), sounds('saber'), sounds('blade'), sounds('large')];
const HUMAN = 0, DROID = 6, GAMORREAN = 15;

const weapon = (row: number, weaponWield = WeaponWield.ONE_HANDED_SWORD) => ({ weaponSound: rows[row], baseItem: { weaponWield } });

function creature(over: object = {}): any {
  return {
    objectType: GameObjectType.Creature, creatureAppearance: { soundapptype: HUMAN }, equipment: {}, effects: [] as any[],
    audioEmitter: { setPriorityGroupId: jest.fn(), playSoundFireAndForget: jest.fn() },
    playSoundSet: jest.fn(), getHP: () => 10, isCurrentAnimationParry: () => false,
    getAppearance: () => ({ abortonparry: false }), setAnimationState: jest.fn(), ...over,
  };
}
const swing = (attacker: any, target: any, over: object = {}) => {
  playHitSounds(attacker, { attackResult: AttackResult.HIT_SUCCESSFUL, weaponAttackType: 1, rangedAttack: false, killingBlow: false, reactObject: target, ...over } as any);
  return attacker.audioEmitter.playSoundFireAndForget.mock.calls.map((c: any[]) => c[0]);
};

beforeEach(() => {
  Object.assign(GameState as any, {
    SWRuleSet: { weaponSounds: rows }, PartyManager: {},
    TwoDAManager: { datatables: new Map([['appearancesndset', { rows: {
      [HUMAN]: { armortype: '****', weapon: '****' }, [DROID]: { armortype: 'armor', weapon: '****' },
      [GAMORREAN]: { armortype: 'leather', weapon: '3' },
    } }]]) },
  });
});
afterEach(() => { jest.restoreAllMocks(); });

describe('the sound of a hit', () => {
  it('comes from the hand that struck', () => {
    const equipment = { RIGHTHAND: weapon(1), LEFTHAND: weapon(2) };
    expect(swing(creature({ equipment }), creature())).toEqual(['saber_leather']);
    expect(swing(creature({ equipment }), creature(), { weaponAttackType: 2 })).toEqual(['blade_leather']);
    expect(swing(creature(), creature(), { weaponAttackType: 7 })).toEqual(['unarmed_leather']);
  });

  it('is the double blade for both of its ends, and the Gamorrean one for Gamorreans', () => {
    const equipment = { RIGHTHAND: weapon(3, WeaponWield.TWO_HANDED_SWORD) };
    expect(swing(creature({ equipment }), creature(), { weaponAttackType: 2 })).toEqual(['large_leather']);
    expect(swing(creature({ creatureAppearance: { soundapptype: GAMORREAN } }), creature(), { weaponAttackType: 7 })).toEqual(['large_leather']);
  });

  it('fits what was struck', () => {
    const attacker = () => creature({ equipment: { RIGHTHAND: weapon(2) } });
    const armoured = { ARMOR: { baseItem: { armorType: 'armor' } } };
    const shield = { type: GameEffectType.EffectForceShield, getInt: () => 1 };
    expect(swing(attacker(), creature({ equipment: armoured }))).toEqual(['blade_armor']);
    expect(swing(attacker(), creature({ creatureAppearance: { soundapptype: DROID } }))).toEqual(['blade_armor']);
    expect(swing(attacker(), creature({ equipment: armoured, effects: [shield] }))).toEqual(['blade_forcefield']);
    const door = { objectType: GameObjectType.Door, getObjectSounds: () => ({ armortype: 'metal' }) };
    expect(swing(attacker(), door)).toEqual(['blade_metal']);
  });

  it('is left out for shots, for misses and when there is no attack', () => {
    const attacker = creature();
    expect(swing(attacker, creature(), { rangedAttack: true })).toEqual([]);
    expect(swing(attacker, creature(), { attackResult: AttackResult.MISS })).toEqual([]);
    expect(swing(attacker, undefined)).toEqual([]);
    playHitSounds(attacker, undefined);
    expect(attacker.audioEmitter.playSoundFireAndForget).not.toHaveBeenCalled();
  });
});

describe('a parry', () => {
  it('clashes only while the target is parrying', () => {
    const attacker = creature({ equipment: { RIGHTHAND: weapon(1) } });
    const target = creature({ isCurrentAnimationParry: () => true });
    expect(swing(attacker, target, { attackResult: AttackResult.PARRIED })).toEqual(['saber_parry']);
    expect(attacker.setAnimationState).not.toHaveBeenCalled();
    expect(target.playSoundSet).not.toHaveBeenCalled();
  });
});

describe('a cry of pain', () => {
  const cries = (target: any, over: object = {}) => { swing(creature(), target, over); return target.playSoundSet.mock.calls; };

  it('always comes from the player\'s own character', () => {
    const player = creature();
    (GameState as any).PartyManager.Player = player;
    jest.spyOn(Math, 'random').mockReturnValue(0.9);
    expect(cries(player)).toEqual([[SSFType.PAIN_2]]);
  });

  it('comes from anyone else one time in five', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0.19);
    expect(cries(creature())).toEqual([[SSFType.PAIN_1]]);
    jest.spyOn(Math, 'random').mockReturnValue(0.2);
    expect(cries(creature())).toEqual([]);
  });

  it('does not come from the dead, the dying or a door', () => {
    jest.spyOn(Math, 'random').mockReturnValue(0);
    expect(cries(creature({ getHP: () => 0 }))).toEqual([]);
    expect(cries(creature(), { killingBlow: true })).toEqual([]);
    expect(cries({ objectType: GameObjectType.Door, playSoundSet: jest.fn() })).toEqual([]);
  });
});
