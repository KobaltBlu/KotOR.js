/**
 * Penalties that a target shrugs off, and being held by an adhesive.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => {
  const GameState: any = { GameKey: 'KOTOR', SWRuleSet: { racialTypeCount: 8 }, GameEffectFactory: {} };
  return { GameState };
});
jest.mock('@engine/combat/combatLog', () => ({ sendFeedbackTo: jest.fn(), sendFeedbackToBoth: jest.fn(), damageWord: () => 'poison' }));

import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameEffectType } from '@core/enums/effects/GameEffectType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { sendFeedbackToBoth } from '@engine/combat/combatLog';
import { EffectAbilityDecrease } from '@engine/effects/EffectAbilityDecrease';
import { EffectAbilityIncrease } from '@engine/effects/EffectAbilityIncrease';
import { EffectACDecrease } from '@engine/effects/EffectACDecrease';
import { EffectACIncrease } from '@engine/effects/EffectACIncrease';
import { EffectAttackDecrease } from '@engine/effects/EffectAttackDecrease';
import { EffectAttackIncrease } from '@engine/effects/EffectAttackIncrease';
import { EffectBlindness } from '@engine/effects/EffectBlindness';
import { EffectDamageDecrease } from '@engine/effects/EffectDamageDecrease';
import { EffectDamageImmunityDecrease } from '@engine/effects/EffectDamageImmunityDecrease';
import { EffectEntangle } from '@engine/effects/EffectEntangle';
import { EffectForceResistanceDecrease } from '@engine/effects/EffectForceResistanceDecrease';
import { EffectMissChance } from '@engine/effects/EffectMissChance';
import { EffectPoison } from '@engine/effects/EffectPoison';
import { EffectMovementSpeedDecrease } from '@engine/effects/EffectMovementSpeedDecrease';
import { EffectSavingThrowDecrease } from '@engine/effects/EffectSavingThrowDecrease';
import { EffectSetAIState } from '@engine/effects/EffectSetAIState';
import { EffectSkillDecrease } from '@engine/effects/EffectSkillDecrease';
import type { GameEffect } from '@engine/effects/GameEffect';
import { canAttackByAIState, canMoveByAIState } from '@engine/module/creature/aiState';
import { GameObjectEffectService } from '@engine/module/game-object/GameObjectEffectService';
import { GameState } from '@engine/runtime/GameState';

const state = GameState as any;

function creature(extra: Record<string, unknown> = {}): any {
  const immunities: number[] = [];
  return {
    objectType: GameObjectType.Creature, effects: [], immunities, aiStateMask: 0xffff,
    combatRound: { hasEffectImmunity: (_: unknown, type: number) => immunities.includes(type) },
    isDead: () => false, getDeadTemp: () => false, multiplyMovementRate: jest.fn(), rebuildMovementRate: jest.fn(), clearAllActions: jest.fn(),
    addEffect(e: any){ e.setAttachedObject(this); e.onApply(this); if(e.applied) this.effects.push(e); },
    removeEffect(e: any){ if(!this.effects.includes(e)) return; this.effects = this.effects.filter((o: any) => o !== e); e.onRemove(); },
    ...extra,
  };
}

function give(who: any, Type: new () => GameEffect, ...ints: number[]): boolean {
  const effect = new Type();
  ints.forEach((value, i) => effect.setInt(i, value));
  who.addEffect(effect);
  return who.effects.includes(effect);
}

beforeEach(() => {
  jest.clearAllMocks();
  state.GameKey = 'KOTOR';
  state.GameEffectFactory = { EffectAttackDecrease, EffectAbilityDecrease, EffectSetAIState };
});

/** Effect, its immunity type, and values that work. */
const DECREASES: [new () => GameEffect, number, number[]][] = [
  [EffectAbilityDecrease, 19, [1, 2]],
  [EffectAttackDecrease, 20, [2, 0, 8]],
  [EffectDamageImmunityDecrease, 22, [1, 10]],
  [EffectACDecrease, 23, [0, 2, 8]],
  [EffectMovementSpeedDecrease, 24, [50]],
  [EffectSavingThrowDecrease, 25, [2, 0, 0, 8]],
  [EffectForceResistanceDecrease, 26, [5]],
  [EffectSkillDecrease, 27, [1, 2, 8]],
];

describe('penalties', () => {
  it.each(DECREASES)('%p stays off those who are immune or cannot be hurt', (Type, immunity, ints) => {
    expect(give(creature(), Type, ...ints)).toBe(true);
    expect(give(creature({ plot: true }), Type, ...ints)).toBe(false);
    const immune = creature();
    immune.immunities.push(immunity);
    expect(give(immune, Type, ...ints)).toBe(false);
    const other = creature();
    other.immunities.push(immunity + 100);
    expect(give(other, Type, ...ints)).toBe(true);
  });

  it('lets a damage penalty reach someone who cannot be hurt, but not someone immune', () => {
    expect(give(creature({ plot: true }), EffectDamageDecrease, 2)).toBe(true);
    const immune = creature();
    immune.immunities.push(21);
    expect(give(immune, EffectDamageDecrease, 2)).toBe(false);
  });

  it('drops amounts that do nothing', () => {
    expect(give(creature(), EffectAbilityDecrease, 1, 0)).toBe(false);
    expect(give(creature(), EffectACDecrease, 0, 0)).toBe(false);
    expect(give(creature(), EffectAttackDecrease, 0)).toBe(false);
    expect(give(creature(), EffectMovementSpeedDecrease, 100)).toBe(false);
    expect(give(creature(), EffectACIncrease, 0, 0)).toBe(false);
    expect(give(creature(), EffectAttackIncrease, 0)).toBe(false);
  });

  it('checks a miss chance in TSL only', () => {
    expect(give(creature(), EffectMissChance, 0)).toBe(true);
    state.GameKey = 'TSL';
    expect(give(creature(), EffectMissChance, 0)).toBe(false);
    expect(give(creature(), EffectMissChance, 101)).toBe(false);
    expect(give(creature(), EffectMissChance, 50)).toBe(true);
  });
});

describe('blindness', () => {
  it('is announced to both sides when immunity stops it, even on those who cannot be hurt', () => {
    const immune = creature({ plot: true });
    immune.immunities.push(7);
    const foe = creature();
    const effect = new EffectBlindness();
    effect.setInt(0, 0x10);
    effect.setCreator(foe);
    immune.addEffect(effect);
    expect(immune.effects).toEqual([]);
    expect(sendFeedbackToBoth).toHaveBeenCalledWith(immune, foe, 0x8b, [immune]);
  });
});

describe('poison', () => {
  it('is announced to both sides as stopped when the target is immune', () => {
    const immune = creature();
    immune.immunities.push(2);
    const foe = creature();
    const effect = new EffectPoison();
    effect.setCreator(foe);
    immune.addEffect(effect);
    expect(effect.pendingRemoval).toBe(true);
    expect(sendFeedbackToBoth).toHaveBeenCalledWith(immune, foe, 0x3e, [immune, 0, 'poison']);
  });
});

describe('ability changes on the fallen', () => {
  it('do not take, unless worn', () => {
    const fallen = creature({ getDeadTemp: () => true });
    expect(give(fallen, EffectAbilityIncrease, 1, 2)).toBe(false);
    const worn = new EffectAbilityIncrease();
    worn.setInt(1, 2);
    worn.setDurationType(GameEffectDurationType.EQUIPPED);
    fallen.addEffect(worn);
    expect(fallen.effects).toEqual([worn]);
  });

  it('come back with a save, except those now refused', () => {
    const who = creature({ getDeadTemp: () => true });
    const kept = new EffectAbilityDecrease();
    kept.setInt(1, 2);
    const empty = new EffectAbilityDecrease();
    who.effects = [kept, empty];
    new GameObjectEffectService(who, {} as any).initEffects();
    expect(who.effects).toEqual([kept]);
  });
});

describe('an adhesive', () => {
  it('drops orders, weakens and roots the target until it wears off', () => {
    const who = creature();
    const effect = new EffectEntangle();
    who.addEffect(effect);
    expect(who.clearAllActions).toHaveBeenCalledWith(true);
    const of = (type: GameEffectType) => who.effects.find((e: any) => e.type === type);
    expect(of(GameEffectType.EffectAttackDecrease).getInt(0)).toBe(2);
    expect(of(GameEffectType.EffectAbilityDecrease).getInt(0)).toBe(1);
    expect(of(GameEffectType.EffectAbilityDecrease).getInt(1)).toBe(4);
    expect(canMoveByAIState(who)).toBe(false);
    expect(canAttackByAIState(who)).toBe(true);

    who.removeEffect(effect);
    expect(who.effects).toEqual([]);
    expect(canMoveByAIState(who)).toBe(true);
  });

  it('slides off the immune, who are told so, and those who cannot be hurt', () => {
    const immune = creature();
    immune.immunities.push(10);
    expect(give(immune, EffectEntangle)).toBe(false);
    expect(sendFeedbackToBoth).toHaveBeenCalledWith(immune, undefined, 0x90, [immune]);
    expect(give(creature({ plot: true }), EffectEntangle)).toBe(false);
    expect(immune.clearAllActions).not.toHaveBeenCalled();
  });
});
