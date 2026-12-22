/**
 * Opening a door that is already swinging open lets the swing finish. A walker
 * pressing on the door runs OnBlocked (and so DoDoorAction OPEN) again and
 * again; restarting the animation each time kept the door shut for good.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import '@engine/runtime/GameState';
import { Door } from '@engine/module/door/Door';
import { ModuleDoorOpenState } from '@core/enums/module/ModuleDoorOpenState';
import { ModuleDoorAnimState } from '@core/enums/module/ModuleDoorAnimState';

function makeDoor(animState: ModuleDoorAnimState): any {
  const door: any = Object.create(Door.prototype);
  door.openState = ModuleDoorOpenState.CLOSED;
  door.alsoOpenState = ModuleDoorOpenState.CLOSED;
  door.animState = animState;
  door.setAnimationState = jest.fn((s: ModuleDoorAnimState) => { door.animState = s; });
  door.updateCollisionState = jest.fn();
  return door;
}

describe('Door.setOpenState', () => {
  it('starts the opening swing on a closed door', () => {
    const door = makeDoor(ModuleDoorAnimState.CLOSED);
    door.setOpenState(ModuleDoorOpenState.OPEN1, true);
    expect(door.setAnimationState).toHaveBeenCalledWith(ModuleDoorAnimState.OPENING1);
    expect(door.alsoOpenState).toBe(ModuleDoorOpenState.OPEN1);
  });

  it.each([
    [ModuleDoorAnimState.OPENING1, ModuleDoorOpenState.OPEN2],
    [ModuleDoorAnimState.OPENING2, ModuleDoorOpenState.OPEN1],
    [ModuleDoorAnimState.OPENING1, ModuleDoorOpenState.OPEN1],
  ])('keeps a door in %p swinging when opened again (%p)', (anim, side) => {
    const door = makeDoor(anim);
    door.alsoOpenState = anim === ModuleDoorAnimState.OPENING1 ? ModuleDoorOpenState.OPEN1 : ModuleDoorOpenState.OPEN2;
    const before = door.alsoOpenState;
    door.setOpenState(side, true);
    expect(door.setAnimationState).not.toHaveBeenCalled();
    expect(door.animState).toBe(anim);
    expect(door.alsoOpenState).toBe(before);
  });
});
