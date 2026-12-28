/**
 * Doors and placeables block with every face of their collision mesh, whatever
 * its material: large lockers and shelves are made of walkable "dirt".
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Box3, Matrix4, Triangle, Vector3 } from "@math";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));

import { isStaticWalkClearDetailed } from "@engine/pathfinding/staticWalkBlockers";
import type { Area } from "@engine/module/area/Area";

/** A 1 m footprint of walkable material round the origin. */
function dirtMesh(){
  const vertices = [new Vector3(-1, -1, 0), new Vector3(1, -1, 0), new Vector3(0, 1, 0)];
  const walkmesh: any = { vertices, matrixWorld: new Matrix4(), mat4: new Matrix4(), edges: new Map() };
  const face = {
    a: 0, b: 1, c: 2, walkmesh, materialIndex: 1,
    surfacemat: { walk: true, walkCheck: true },
    normal: new Vector3(0, 0, 1),
    triangle: new Triangle(vertices[0], vertices[1], vertices[2]),
    pointInFace2d: (p: Vector3) => p.y >= -1 && Math.abs(p.x) <= (1 - p.y) / 2,
  };
  walkmesh.faces = [face];
  walkmesh.walkableFaces = [face];
  return walkmesh;
}

const from = new Vector3(-4, 0, 0);
const to = new Vector3(4, 0, 0);
const box = new Box3(new Vector3(-1, -1, 0), new Vector3(1, 1, 2));

describe("object collision meshes of walkable material", () => {
  it("a locker blocks the way", () => {
    const locker = {
      id: 5, position: new Vector3(), box, isStatic: () => true, syncWalkmeshMatrix: () => {},
      collisionManager: { walkmesh: dirtMesh() },
    };
    const area = { id: 1, doors: [], placeables: [locker], rooms: [], creatures: [] } as unknown as Area;
    expect(isStaticWalkClearDetailed(area, from, to, { personalSpace: 0.3 })).toEqual({ clear: false, blockingObjectId: 5 });
  });

  it("an open door blocks with its open mesh", () => {
    const mesh = dirtMesh();
    const door = {
      id: 6, position: new Vector3(), facing: 0, box, isOpen: () => true, syncWalkmeshMatrix: () => {},
      getWalkmeshForOpenState: () => mesh, collisionManager: { walkmesh: mesh },
    };
    const area = { id: 2, doors: [door], placeables: [], rooms: [], creatures: [] } as unknown as Area;
    expect(isStaticWalkClearDetailed(area, from, to, { personalSpace: 0.3 })).toEqual({ clear: false, blockingObjectId: 6 });
  });
});
