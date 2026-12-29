/**
 * A bashed door swings open (or plays a dead animation if its model has one),
 * and two seconds later is removed from the area unless it leads to another area.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { DOOR_DESTROY_DELAY_SEC, Door } from '@engine/module/door/Door';
import { ModuleDoorOpenState } from '@core/enums/module/ModuleDoorOpenState';
import { ModuleDoorAnimState } from '@core/enums/module/ModuleDoorAnimState';
import { GpuOdysseyModel } from '@engine/render/gpu/GpuOdysseyModel';

const addEvent = jest.fn();
const getFutureTimeFromSeconds = jest.fn((s: number) => ({ pauseDay: 1, pauseTime: s * 1000 }));

class FakeDestroyEvent {
  object: unknown; day = 0; time = 0;
  setObject(o: unknown){ this.object = o; }
  setDay(d: number){ this.day = d; }
  setTime(t: number){ this.time = t; }
}

function makeDoor(linkedToFlags = 0, isDestroyable = true): any {
  const door: any = Object.create(Door.prototype);
  door.openState = ModuleDoorOpenState.CLOSED;
  door.alsoOpenState = ModuleDoorOpenState.CLOSED;
  door.linkedToFlags = linkedToFlags;
  door.isDestroyable = isDestroyable;
  door.scripts = {};
  door.setAnimationState = jest.fn((s: ModuleDoorAnimState) => { door.animState = s; });
  door.updateCollisionState = jest.fn();
  door.destroy = jest.fn();
  return door;
}

describe('bashed door', () => {
  beforeEach(() => {
    addEvent.mockClear();
    (GameState as any).module = { timeManager: { getFutureTimeFromSeconds }, addEvent };
    (GameState as any).GameEventFactory = { EventDestroyObject: FakeDestroyEvent };
  });

  it('plays the dead animation, not the default one', () => {
    const door = makeDoor();
    door.setOpenState(ModuleDoorOpenState.DESTROYED, true);
    expect(door.setAnimationState).toHaveBeenCalledWith(ModuleDoorAnimState.DEAD);
    expect(door.alsoOpenState).toBe(ModuleDoorOpenState.DESTROYED);
  });

  it('is still destroyed after a load, without dying again', () => {
    const door = makeDoor(2);
    door.openState = door.alsoOpenState = ModuleDoorOpenState.DESTROYED;
    const onDeath = { run: jest.fn() };
    door.scripts = new Proxy({}, { get: () => onDeath });
    door.restoreOpenState();
    door.applyDeath();
    expect(door.openState).toBe(ModuleDoorOpenState.DESTROYED);
    expect(door.isPassable()).toBe(true);
    expect(door.setAnimationState).toHaveBeenCalledWith(ModuleDoorAnimState.DEAD);
    expect(onDeath.run).not.toHaveBeenCalled();
  });

  it('keeps swinging open when its model has no dead animation', () => {
    const door = makeDoor();
    const model = Object.create(GpuOdysseyModel.prototype);
    Object.defineProperty(model, 'odysseyAnimations', {
      value: ['opening1', 'opened1', 'closed'].map((name) => ({ name })),
    });
    door.model = model;
    door.setOpenState(ModuleDoorOpenState.DESTROYED, true);
    expect(door.setAnimationState).not.toHaveBeenCalled();
    expect(door.alsoOpenState).toBe(ModuleDoorOpenState.DESTROYED);
  });

  it('unlocks, stops taking damage and opens away from the basher at 0 HP', () => {
    const door = makeDoor();
    const basher = {};
    door.combatData = { lastDamager: basher };
    door.plot = false;
    door.locked = true;
    door.getHP = () => 0;
    door.setLocked = jest.fn((value: boolean) => { door.locked = value; });
    door.openDoor = jest.fn();
    door.onDamaged();
    expect(door.plot).toBe(true);
    expect(door.locked).toBe(false);
    expect(door.openDoor).toHaveBeenCalledWith(basher);
    door.onDamaged();
    expect(door.openDoor).toHaveBeenCalledTimes(1);
  });

  it('stays shut while it still has HP', () => {
    const door = makeDoor();
    door.combatData = { lastDamager: {} };
    door.plot = false;
    door.getHP = () => 5;
    door.openDoor = jest.fn();
    door.onDamaged();
    expect(door.openDoor).not.toHaveBeenCalled();
    expect(door.plot).toBe(false);
  });

  it('is removed from the area two seconds after it dies', () => {
    const door = makeDoor();
    door.destroyDoor(undefined);
    expect(DOOR_DESTROY_DELAY_SEC).toBe(2);
    expect(getFutureTimeFromSeconds).toHaveBeenCalledWith(2);
    expect(addEvent).toHaveBeenCalledTimes(1);
    const event = addEvent.mock.calls[0][0] as FakeDestroyEvent;
    expect(event).toBeInstanceOf(FakeDestroyEvent);
    expect(event.object).toBe(door);
    expect(event.time).toBe(2000);
  });

  it.each([1, 2])('stays, destroyed, when it leads to another area (LinkedToFlags %p)', (flags) => {
    const door = makeDoor(flags);
    door.destroyDoor(undefined);
    expect(addEvent).not.toHaveBeenCalled();
    expect(door.alsoOpenState).toBe(ModuleDoorOpenState.DESTROYED);
  });

  it('stays when it is not destroyable', () => {
    const door = makeDoor(0, false);
    door.destroyDoor(undefined);
    expect(addEvent).not.toHaveBeenCalled();
  });

  it('runs its OnDeath script before it is destroyed', () => {
    const door = makeDoor();
    const run = jest.fn();
    // Every hook slot answers with the same script, so OnDeath finds it.
    door.scripts = new Proxy({}, { get: () => ({ run }) });
    door.destroyDoor(undefined);
    expect(run).toHaveBeenCalledWith(door);
    expect(addEvent).toHaveBeenCalledTimes(1);
  });
});
