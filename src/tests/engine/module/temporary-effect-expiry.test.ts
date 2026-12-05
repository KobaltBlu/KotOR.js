/**
 * A temporary effect applied in play runs for its duration from the moment it
 * is applied. Instant effects spawn temporary internal states with no expiry
 * of their own (HK-50's self-destruct knocks the party down with an instant
 * EffectForcePushed): without an expiry they never counted down and the party
 * stayed flagged as knocked down.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/effects/effect-bonuses', () => ({ getForceResistanceBonus: () => 0 }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => false }));
jest.mock('@engine/runtime/context', () => ({ getDefaultRuntimeContext: () => ({}) }));

import { GameObjectEffectService } from '@engine/module/gameobject/GameObjectEffectService';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';

function makeRuntime(loading = false){
  const getFutureTimeFromSeconds = jest.fn((seconds: number) => ({ pauseDay: 3, pauseTime: 1000 + seconds * 1000 }));
  return {
    runtime: {
      getModule: () => ({ timeManager: { getFutureTimeFromSeconds } }),
      nextEffectId: () => 1,
      isLoadingSave: () => loading,
    } as any,
    getFutureTimeFromSeconds,
  };
}

function makeEffect(durationType: number, duration: number, expire = { day: 0, time: 0 }){
  return {
    type: 0x08,
    initialized: true,
    id: 1,
    applied: false,
    discardAfterApply: false,
    duration,
    expireDay: expire.day,
    expireTime: expire.time,
    getDurationType: () => durationType,
    setExpireDay(v: number){ this.expireDay = v; },
    setExpireTime(v: number){ this.expireTime = v; },
    setAttachedObject: jest.fn(),
    loadModel: jest.fn(),
    onApply(){ this.applied = true; },
  } as any;
}

describe('temporary effect expiry on apply', () => {
  it('a temporary effect with no expiry gets now + its duration', () => {
    const { runtime, getFutureTimeFromSeconds } = makeRuntime();
    const host: any = { effects: [] };
    const effect = makeEffect(GameEffectDurationType.TEMPORARY, 2.5);
    new GameObjectEffectService(host, runtime).addEffect(effect);
    expect(getFutureTimeFromSeconds).toHaveBeenCalledWith(2.5);
    expect([effect.expireDay, effect.expireTime]).toEqual([3, 3500]);
    expect(host.effects).toEqual([effect]);
  });

  it('a zero-duration temporary effect expires straight away', () => {
    const { runtime } = makeRuntime();
    const effect = makeEffect(GameEffectDurationType.TEMPORARY, 0);
    new GameObjectEffectService({ effects: [] } as any, runtime).addEffect(effect);
    expect([effect.expireDay, effect.expireTime]).toEqual([3, 1000]);
  });

  it('an expiry already set (ApplyEffectToObject, linked children) is kept', () => {
    const { runtime, getFutureTimeFromSeconds } = makeRuntime();
    const effect = makeEffect(GameEffectDurationType.TEMPORARY, 6, { day: 9, time: 42 });
    new GameObjectEffectService({ effects: [] } as any, runtime).addEffect(effect);
    expect(getFutureTimeFromSeconds).not.toHaveBeenCalled();
    expect([effect.expireDay, effect.expireTime]).toEqual([9, 42]);
  });

  it('permanent and instant effects get no expiry', () => {
    const { runtime } = makeRuntime();
    for(const type of [GameEffectDurationType.PERMANENT, GameEffectDurationType.INSTANT]){
      const effect = makeEffect(type, 0);
      new GameObjectEffectService({ effects: [] } as any, runtime).addEffect(effect);
      expect([effect.expireDay, effect.expireTime]).toEqual([0, 0]);
    }
  });

  it('effects added while a save is loading keep what they were saved with', () => {
    const { runtime, getFutureTimeFromSeconds } = makeRuntime(true);
    const effect = makeEffect(GameEffectDurationType.TEMPORARY, 4);
    new GameObjectEffectService({ effects: [] } as any, runtime).addEffect(effect);
    expect(getFutureTimeFromSeconds).not.toHaveBeenCalled();
    expect([effect.expireDay, effect.expireTime]).toEqual([0, 0]);
  });
});
