/**
 * @jest-environment node
 *
 * Door and MiniGamePlayer pick their room by casting down onto the walkmeshes
 * of rooms whose box contains them. The room whose walkmesh is hit wins;
 * previously the hit was looked up through a renderer mesh that room
 * walkmeshes never tagged, so the first candidate room always won.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Box3, Raycaster, Vector3 } from "@math";

const mockGameState: any = {
  raycaster: new Raycaster(),
  module: { area: { rooms: [] as any[] } },
};
jest.mock("@engine/runtime/GameState", () => ({ GameState: mockGameState }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/runtime/ModuleLoadCoordinator", () => ({
  ModuleLoadCoordinator: { LoadModuleWithAreaTransitionFade: jest.fn() },
}));
jest.mock("@core/filesystem/ConfigClient", () => ({
  ConfigClient: { get: jest.fn(() => false) },
}));

// Load order matters: Trigger pulls in the GameObject graph before Door does.
import "@engine/module/Trigger";
import { Door } from "@engine/module/Door";
import { MiniGamePlayer } from "@engine/module/minigame/MiniGamePlayer";
import { OdysseyModel3D } from "@engine/render/three/odyssey/OdysseyModel3D";
import { makeGridWalkmesh } from "../odyssey/walkmesh-test-utils";

/** Two rooms whose boxes both contain (5, 5); only the second has floor there. */
function makeRooms(){
  const bigBox = new Box3(new Vector3(-50, -50, -50), new Vector3(50, 50, 50));
  const noFloorHere = { box: bigBox.clone(), collisionManager: { walkmesh: makeGridWalkmesh(4, 20, 20) } };
  const floorHere = { box: bigBox.clone(), collisionManager: { walkmesh: makeGridWalkmesh(10, 0, 0) } };
  return [noFloorHere, floorHere];
}

describe("getCurrentRoom walkmesh hit", () => {
  it("Door attaches to the room whose walkmesh is under it", () => {
    const rooms = makeRooms();
    const door: any = Object.create(Door.prototype);
    Object.assign(door, {
      room: undefined,
      rooms: [],
      roomIds: [99],
      box: new Box3(new Vector3(4, 4, -1), new Vector3(6, 6, 3)),
      position: new Vector3(5, 5, 0),
      area: { rooms },
      attachToRoom: jest.fn(),
      findWalkableFace: jest.fn(),
    });

    Door.prototype.getCurrentRoom.call(door);

    expect(door.attachToRoom).toHaveBeenCalledTimes(1);
    expect(door.attachToRoom).toHaveBeenCalledWith(rooms[1]);
    // Stale ids from earlier lookups are cleared.
    expect(door.roomIds).toEqual([0, 1]);
  });

  it("MiniGamePlayer attaches to the room whose walkmesh is under it", () => {
    const rooms = makeRooms().map((room) => {
      const model: any = Object.create(OdysseyModel3D.prototype);
      model.box = room.box;
      return { ...room, model };
    });
    mockGameState.module.area.rooms = rooms;

    const player: any = Object.create(MiniGamePlayer.prototype);
    Object.assign(player, {
      room: undefined,
      rooms: [],
      roomIds: [],
      box: new Box3(new Vector3(4, 4, -1), new Vector3(6, 6, 3)),
      position: new Vector3(5, 5, 0),
      attachToRoom: jest.fn(),
      findWalkableFace: jest.fn(),
    });

    MiniGamePlayer.prototype.getCurrentRoom.call(player);

    expect(player.attachToRoom).toHaveBeenCalledTimes(1);
    expect(player.attachToRoom).toHaveBeenCalledWith(rooms[1]);
  });
});
