/**
 * The fly camera leaves the player behind, so the player's room VIS set
 * would hide whatever it flies to: every room is shown while flying (the
 * frustum cull keeps what the camera sees) and the VIS set comes back after.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ClientCameraMode } from '@engine/enums/engine/ClientCameraMode';
import { EngineMode } from '@engine/enums/engine/EngineMode';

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
