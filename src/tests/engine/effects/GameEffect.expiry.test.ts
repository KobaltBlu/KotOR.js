/**
 * A temporary effect ends when the game clock passes its expiry, however the
 * clock got there.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const clock = { now: 0 };
jest.mock('@engine/runtime/GameState', () => ({
  GameState: { module: { timeManager: { getMilisecondsElapsed: (_day: number, time: number) => clock.now - time } } },
}));

import { GameEffect } from '@engine/effects/GameEffect';
import { GameEffectDurationType } from '@core/enums/effects/GameEffectDurationType';
import { GameState } from '@engine/runtime/GameState';

function effect(){
  const e = new GameEffect();
  e.setDurationType(GameEffectDurationType.TEMPORARY);
  e.setDuration(10);
  e.setExpireDay(1);
  e.setExpireTime(10000);
  e.onDurationEnd = jest.fn() as any;
  return e;
}

describe('a temporary effect', () => {
  it('ends once the clock is past its expiry, not after so many updates', () => {
    const e = effect();
    clock.now = 10000;
    e.update(60);
    e.update(60);
    expect(e.onDurationEnd).not.toHaveBeenCalled();
    clock.now = 10001;
    e.update(0.01);
    expect(e.onDurationEnd).toHaveBeenCalledTimes(1);
  });

  it('counts down by itself while time is stopped', () => {
    (GameState as any).timeStopActive = true;
    clock.now = 0;
    const e = effect();
    e.update(10);
    e.update(0.1);
    expect(e.onDurationEnd).toHaveBeenCalledTimes(1);
  });
});
