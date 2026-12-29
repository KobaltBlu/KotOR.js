/** @jest-environment node */
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { ModuleDoorOpenState } from '@core/enums/module/ModuleDoorOpenState';
import { Door } from '@engine/module/door/Door';
import { GameObject } from '@engine/module/game-object/GameObject';
import { setMultiplayerRole, setRemoteCreatures } from '@engine/multiplayer/multiplayerRole';
import { OrderKind } from '@engine/multiplayer/orders/Order';
import type { Order } from '@engine/multiplayer/orders/Order';
import { GameState } from '@engine/runtime/GameState';
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';

const person = (id: number): any => Object.assign(Object.create(GameObject.prototype), { id });
const own = person(1);
const guests = person(2);
const door: any = Object.assign(Object.create(Door.prototype), {
  id: 7, openState: ModuleDoorOpenState.OPEN1, getLinkedToModule: () => 'TAR_M02AC', getLinkedTo: () => 'TAR02_SW02ACA',
});
let load: jest.SpiedFunction<typeof ModuleLoadCoordinator.LoadModuleWithAreaTransitionFade>;

beforeEach(() => {
  Object.assign(GameState as any, { Mode: EngineMode.INGAME, PartyManager: { party: [own, guests], getCurrentPlayer: () => own, CanPartyTravel: () => true } });
  load = jest.spyOn(ModuleLoadCoordinator, 'LoadModuleWithAreaTransitionFade').mockImplementation((() => {}) as any);
});
afterEach(() => { setMultiplayerRole('single'); jest.restoreAllMocks(); });

it('is up to the host when a guest walks out, and not when they do so themselves', () => {
  const exit = jest.fn<(creature: any, way: any, goOn: () => void) => void>();
  setMultiplayerRole('host', { exit });
  setRemoteCreatures([guests.id]);
  door.transitNPC(guests);
  expect(load).not.toHaveBeenCalled();
  exit.mock.calls[0][2]();
  expect(load).toHaveBeenCalledWith('tar_m02ac', 'tar02_sw02aca', guests);
  door.transitNPC(own);
  expect(exit).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledTimes(2);
});

it('is reported by a guest, though not with every step', () => {
  const orders: Order[] = [];
  setMultiplayerRole('guest', { order: (o: Order) => orders.push(o) } as any);
  door.transitNPC(own);
  door.transitNPC(own);
  expect(orders.map((o) => [o.kind, o.target])).toEqual([[OrderKind.Exit, 7]]);
  expect(load).not.toHaveBeenCalled();
});
