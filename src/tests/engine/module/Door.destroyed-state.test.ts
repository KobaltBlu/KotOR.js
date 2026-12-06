/**
 * A bashed door plays its dead animation, and two seconds later is removed
 * from the area unless it leads to another area.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { DOOR_DESTROY_DELAY_SEC, Door } from '@engine/module/Door';
import { ModuleDoorOpenState } from '@core/enums/module/ModuleDoorOpenState';
import { ModuleDoorAnimState } from '@core/enums/module/ModuleDoorAnimState';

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
