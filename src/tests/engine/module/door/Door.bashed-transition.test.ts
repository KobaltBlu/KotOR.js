/**
 * A linked door that was bashed or cut down still takes the party leader to
 * the next area when they walk through it. Both games move the leader across
 * any linked door that is not shut, and a destroyed door is not shut.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';
import { Door } from '@engine/module/door/Door';
import { GameObject } from '@engine/module/game-object/GameObject';
import { ModuleDoorOpenState } from '@core/enums/module/ModuleDoorOpenState';
import { EngineMode } from '@engine/enums/engine/EngineMode';

function makeDoor(openState: ModuleDoorOpenState): any {
  const door: any = Object.create(Door.prototype);
  door.openState = openState;
  door.alsoOpenState = openState;
  door.getLinkedToModule = () => 'LEV_M40AD';
  door.getLinkedTo = () => 'LEV40_SW40AD20';
  return door;
}

describe('Door transition when walked through', () => {
  const leader: any = Object.create(GameObject.prototype);
  let load: jest.SpiedFunction<typeof ModuleLoadCoordinator.LoadModuleWithAreaTransitionFade>;

  function arrange(){
    (GameState as any).PartyManager = { getCurrentPlayer: () => leader, CanPartyTravel: () => true };
    (GameState as any).Mode = EngineMode.INGAME;
    load = jest.spyOn(ModuleLoadCoordinator, 'LoadModuleWithAreaTransitionFade').mockImplementation((() => {}) as any);
  }

  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['open one way', ModuleDoorOpenState.OPEN1],
    ['open the other way', ModuleDoorOpenState.OPEN2],
    ['destroyed', ModuleDoorOpenState.DESTROYED],
  ])('moves the leader through a %s linked door', (_label, state) => {
    arrange();
    makeDoor(state).transitNPC(leader);
    expect(load).toHaveBeenCalledWith('lev_m40ad', 'lev40_sw40ad20', expect.anything());
  });

  it('does nothing for a closed linked door', () => {
    arrange();
    makeDoor(ModuleDoorOpenState.CLOSED).transitNPC(leader);
    expect(load).not.toHaveBeenCalled();
  });

  it('counts a destroyed door as passable but not open', () => {
    const door = makeDoor(ModuleDoorOpenState.DESTROYED);
    expect(door.isOpen()).toBe(false);
    expect(door.isPassable()).toBe(true);
  });
});
