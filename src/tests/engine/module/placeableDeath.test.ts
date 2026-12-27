/**
 * @jest-environment node
 *
 * A placeable killed by a death effect plays its dead pose, runs OnDeath and
 * is destroyed two seconds later (its inventory goes into a body bag then).
 */
import { describe, expect, it, jest, beforeEach } from '@jest/globals';

const gameState: any = {};
jest.mock('@engine/runtime/GameState', () => ({ GameState: gameState }));
jest.mock('@engine/module/guards/isCreature', () => ({
  isCreature: (o: any) => !!o && o.__creature === true,
}));
jest.mock('@engine/module/guards/isPlaceable', () => ({
  isPlaceable: (o: any) => !!o && o.__placeable === true,
}));

import { EffectDeath } from '@engine/effects/EffectDeath';
import { applyPlaceableDeath, PLACEABLE_DESTROY_DELAY_SEC } from '@engine/module/placeableDeath';
import { ModulePlaceableAnimState } from '@core/enums/module/ModulePlaceableAnimState';
import { ScriptHook } from '@core/enums/module/ScriptHook';

class FakeDestroyEvent {
  object: any; day = 0; time = 0;
  setObject(o: any){ this.object = o; }
  setDay(d: number){ this.day = d; }
  setTime(t: number){ this.time = t; }
}

function makePlaceable(overrides: Record<string, any> = {}){
  let hp = 10;
  const onDeath = { run: jest.fn() };
  const p: any = {
    __placeable: true,
    plot: false,
    min1HP: false,
    destroyed: false,
    deathApplied: false,
    combatData: {},
    scripts: { [ScriptHook.PlaceableOnDeath]: onDeath },
    getHP: () => hp,
    setHP: (v: number) => { hp = v; },
    clearAllActions: jest.fn(),
    setAnimationState: jest.fn(),
    destroy: jest.fn(),
    ...overrides,
  };
  p.applyDeath = () => applyPlaceableDeath(p);
  return { p, onDeath };
}

describe('placeable death', () => {
  let addEvent: jest.Mock;
  let seconds: number[];

  beforeEach(() => {
    addEvent = jest.fn();
    seconds = [];
    gameState.GameEventFactory = { EventDestroyObject: FakeDestroyEvent };
    gameState.MenuManager = { MenuContainer: undefined };
    gameState.module = {
      addEvent,
      timeManager: {
        getFutureTimeFromSeconds: (s: number) => { seconds.push(s); return { pauseDay: 1, pauseTime: 2000 }; },
      },
    };
  });

  it('plays the dead pose, runs OnDeath and queues its destruction', () => {
    const { p, onDeath } = makePlaceable();
    const effect = new EffectDeath();
    effect.setAttachedObject(p);
    effect.onApply();

    expect(p.getHP()).toBe(-11);
    expect(p.setAnimationState).toHaveBeenCalledWith(ModulePlaceableAnimState.DEAD);
    expect(onDeath.run).toHaveBeenCalledWith(p);
    expect(seconds).toEqual([PLACEABLE_DESTROY_DELAY_SEC]);
    expect(addEvent).toHaveBeenCalledTimes(1);
    const event = addEvent.mock.calls[0][0] as FakeDestroyEvent;
    expect(event).toBeInstanceOf(FakeDestroyEvent);
    expect(event.object).toBe(p);
    expect(p.destroy).not.toHaveBeenCalled();
  });

  it('runs only once', () => {
    const { p, onDeath } = makePlaceable();
    p.applyDeath();
    p.applyDeath();
    expect(onDeath.run).toHaveBeenCalledTimes(1);
    expect(addEvent).toHaveBeenCalledTimes(1);
  });

  it('leaves plot placeables alone', () => {
    const { p, onDeath } = makePlaceable({ plot: true });
    const effect = new EffectDeath();
    effect.setAttachedObject(p);
    effect.onApply();
    expect(p.getHP()).toBe(10);
    expect(onDeath.run).not.toHaveBeenCalled();
    expect(addEvent).not.toHaveBeenCalled();
  });

  it('closes its container screen when open', () => {
    const { p } = makePlaceable();
    const close = jest.fn();
    gameState.MenuManager = { MenuContainer: { container: p, isVisible: () => true, close } };
    p.applyDeath();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
