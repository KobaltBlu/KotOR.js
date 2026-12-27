/**
 * @jest-environment node
 *
 * The room at a point is the first with walkable floor under or over it.
 */
import { describe, expect, test, jest } from '@jest/globals';
import { Box3, Vector3 } from "@math";

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock("@engine/render/odyssey", () => ({ OdysseyFace3: class {}, OdysseyModel3D: class {}, OdysseyObject3D: class {} }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/nwscript/NWScriptInstance", () => ({ NWScriptInstance: class {} }));
jest.mock("@engine/render/FollowerCamera", () => ({ FollowerCamera: {} }));

import { Area } from '@engine/module/area/Area';

type Rect = [number, number, number, number];

/** A room whose floor covers the given x/y rectangles; its box spans them all. */
function makeRoom(name: string, floors: Rect[], z = 0): any {
  const box = new Box3();
  for(const [x0, y0, x1, y1] of floors){
    box.expandByPoint(new Vector3(x0, y0, z));
    box.expandByPoint(new Vector3(x1, y1, z));
  }
  const walkableFaces = floors.map(([x0, y0, x1, y1]) => ({
    pointInFace2d: (p: Vector3) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1,
  }));
  return { roomName: name, box, collisionManager: { walkmesh: { box, walkableFaces } } };
}

function makeArea(rooms: any[]): Area {
  const area = Object.create(Area.prototype) as Area;
  area.rooms = rooms;
  return area;
}

describe('Area.getRoomAtPosition', () => {
  test('finds the floor far below a camera, but not beyond 1000 m', () => {
    const room = makeRoom('a', [[0, 0, 10, 10]]);
    const area = makeArea([room]);
    expect(area.getRoomAtPosition(new Vector3(5, 5, 50))).toBe(room);
    expect(area.getRoomAtPosition(new Vector3(5, 5, Area.ROOM_PROBE_HALF_HEIGHT + 5))).toBeUndefined();
  });

  test('a point over no floor has no room, even inside a room box', () => {
    const area = makeArea([makeRoom('a', [[0, 0, 10, 10], [20, 20, 30, 30]])]);
    expect(area.getRoomAtPosition(new Vector3(15, 15, 1))).toBeUndefined();
    expect(area.getRoomAtPosition(new Vector3(100, 100, 1))).toBeUndefined();
  });

  test('where boxes overlap, the room whose floor is there wins', () => {
    const lShaped = makeRoom('a', [[0, 0, 30, 5], [0, 0, 5, 30]]);
    const inner = makeRoom('b', [[10, 10, 20, 20]]);
    expect(makeArea([lShaped, inner]).getRoomAtPosition(new Vector3(15, 15, 1))).toBe(inner);
  });

  test('takes the first of two rooms sharing the floor', () => {
    const a = makeRoom('a', [[0, 0, 10, 10]]);
    const b = makeRoom('b', [[0, 0, 10, 10]]);
    expect(makeArea([a, b]).getRoomAtPosition(new Vector3(5, 5, 2))).toBe(a);
  });
});
