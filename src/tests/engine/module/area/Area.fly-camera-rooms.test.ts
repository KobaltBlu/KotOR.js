/**
 * The fly camera leaves the player behind, so the player's room VIS set
 * would hide whatever it flies to: every room is shown while flying (the
 * frustum cull keeps what the camera sees) and the VIS set comes back after.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ClientCameraMode } from '@engine/enums/engine/ClientCameraMode';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import { Vector3 } from '@math';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { Mode: 0, clientCameraMode: 0 } }));
jest.mock('@engine/render/odyssey', () => ({ OdysseyFace3: class {}, OdysseyModel3D: class {}, OdysseyObject3D: class {} }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/nwscript/NWScriptInstance', () => ({ NWScriptInstance: class {} }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));

import { GameState } from '@engine/runtime/GameState';
import { Area } from '@engine/module/area/Area';

const game = GameState as any;

/** Two rooms; the player's VIS set shows only the first. */
function fakeArea(){
  const rooms = [0, 1].map(() => ({ model: { userData: { visActive: false } } }));
  const area: any = {
    rooms,
    showAllRooms: false,
    allRoomsShown: false,
    lastRoom: 'room0',
    updateVisRooms: jest.fn(() => {
      rooms[0].model.userData.visActive = true;
      rooms[1].model.userData.visActive = false;
    }),
  };
  return area;
}

const shown = (area: any) => area.rooms.map((r: any) => r.model.userData.visActive);

beforeEach(() => {
  game.Mode = EngineMode.INGAME;
  game.clientCameraMode = ClientCameraMode.ON_A_STICK;
});

describe('Area.updateRoomVisibility with the fly camera', () => {
  it('keeps the player VIS set on the chase camera', () => {
    const area = fakeArea();
    Area.prototype.updateRoomVisibility.call(area, 0);
    expect(shown(area)).toEqual([true, false]);
  });

  it('shows every room while flying, then returns to the VIS set', () => {
    const area = fakeArea();
    game.clientCameraMode = ClientCameraMode.NAVIGATE;
    Area.prototype.updateRoomVisibility.call(area, 0);
    expect(shown(area)).toEqual([true, true]);
    expect(area.allRoomsShown).toBe(true);

    game.clientCameraMode = ClientCameraMode.ON_A_STICK;
    Area.prototype.updateRoomVisibility.call(area, 0);
    expect(shown(area)).toEqual([true, false]);
    expect(area.allRoomsShown).toBe(false);
    // The VIS set is rebuilt from scratch, not kept from before the flight.
    expect(area.lastRoom).toBeUndefined();
  });

  it('leaves dialogs and menus to their own rooms', () => {
    const area = fakeArea();
    game.clientCameraMode = ClientCameraMode.NAVIGATE;
    game.Mode = EngineMode.DIALOG;
    Area.prototype.updateRoomVisibility.call(area, 0);
    expect(shown(area)).toEqual([true, false]);
  });
});

describe('rooms drawn in a minigame', () => {
  it('are the one under the player and those visible from it, and stay when the player leaves it', () => {
    const at = new Vector3(5, 0, 0);
    const room = (x: number, linked: any[] = []): any => ({
      collisionManager: { walkmesh: {
        box: { min: new Vector3(x, -5, 0), max: new Vector3(x + 10, 5, 1) },
        walkableFaces: [{ pointInFace2d: (p: Vector3) => p.x >= x && p.x <= x + 10 && Math.abs(p.y) <= 5 }],
      } },
      linkedRoomsArray: linked,
      model: { userData: {} }, sounds: [] as any[],
      show(){ this.shown = true; }, hide(){ this.shown = false; },
    });
    const b = room(20), a = room(0, [b]), c = room(40);
    const player = { models: [{ getWorldPosition: (out: Vector3) => out.copy(at) }] };
    const area: any = Object.assign(Object.create(Area.prototype), { rooms: [a, b, c], miniGame: { player } });
    const drawn = () => { game.Mode = EngineMode.MINIGAME; area.updateVisRooms(0); return [a, b, c].map((r) => r.shown); };
    at.set(-100, 0, 0);
    expect(drawn()).toEqual([true, true, true]);
    at.set(5, 0, 0);
    expect(drawn()).toEqual([true, true, false]);
    at.set(-100, 0, 0);
    expect(drawn()).toEqual([true, true, false]);
    at.set(45, 0, 0);
    expect(drawn()).toEqual([false, false, true]);
  });
});
