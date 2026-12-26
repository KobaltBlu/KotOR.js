/**
 * Regeneration heals once per interval (milliseconds), and what it hands out
 * is instant even when a worn item is the source.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockClock = { now: 0 };
const mockState: any = {
  module: { timeManager: {
    get pauseDay(){ return 0; },
    get pauseTime(){ return mockClock.now; },
    getMilisecondsElapsed: (_day: number, time: number) => mockClock.now - time,
  } },
};
jest.mock('@engine/runtime/GameState', () => ({ GameState: mockState }));

import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { EffectHeal } from '@engine/effects/EffectHeal';
import { EffectHealForcePoints } from '@engine/effects/EffectHealForcePoints';
import { EffectRegenerate } from '@engine/effects/EffectRegenerate';

let wearer: any;

function regenerate(property: number): EffectRegenerate {
  const effect = new EffectRegenerate();
  effect.setInt(0, 2);
  effect.setInt(1, 6000);
  effect.setInt(4, property);
  effect.setDurationType(GameEffectDurationType.EQUIPPED);
  effect.object = wearer;
  effect.onApply();
  return effect;
}

beforeEach(() => {
  mockClock.now = 0;
  mockState.GameEffectFactory = { EffectHeal, EffectHealForcePoints };
  wearer = {
    objectType: GameObjectType.Creature, addEffect: jest.fn(),
    hp: 10, getHP(){ return this.hp; }, getOwnHP(){ return this.hp; }, getMaxHP: () => 20,
    fp: 10, getFP(){ return this.fp; }, getMaxFP: () => 20,
  };
});

describe('EffectRegenerate', () => {
  it('heals every 6000 milliseconds', () => {
    const effect = regenerate(35);
    mockClock.now = 5999;
    effect.update(0);
    expect(wearer.addEffect).not.toHaveBeenCalled();
    mockClock.now = 6000;
    effect.update(0);
    effect.update(0);
    mockClock.now = 12000;
    effect.update(0);
    expect(wearer.addEffect).toHaveBeenCalledTimes(2);
    const heal = wearer.addEffect.mock.calls[0][0];
    expect(heal).toBeInstanceOf(EffectHeal);
    expect(heal.getInt(0)).toBe(2);
    expect(heal.getDurationType()).toBe(GameEffectDurationType.INSTANT);
  });

  it('restores Force points for the Force property, leaving nothing on the wearer', () => {
    const effect = regenerate(54);
    mockClock.now = 6000;
    effect.update(0);
    const heal = wearer.addEffect.mock.calls[0][0];
    expect(heal).toBeInstanceOf(EffectHealForcePoints);
    expect(heal.getDurationType()).toBe(GameEffectDurationType.INSTANT);
    expect(heal.discardAfterApply).toBe(true);
  });

  it('waits while there is nothing to regain, and gives the fallen nothing', () => {
    const vitality = regenerate(35);
    const force = regenerate(54);
    mockClock.now = 6000;
    wearer.hp = 20;
    wearer.fp = 20;
    vitality.update(0);
    force.update(0);
    wearer.hp = 0;
    wearer.fp = 10;
    vitality.update(0);
    force.update(0);
    expect(wearer.addEffect).not.toHaveBeenCalled();
    wearer.hp = 19;
    vitality.update(0);
    expect(wearer.addEffect).toHaveBeenCalledTimes(1);
  });
});
