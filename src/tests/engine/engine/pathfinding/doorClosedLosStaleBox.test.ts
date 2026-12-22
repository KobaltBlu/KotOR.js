/**
 * @jest-environment node
 *
 * Regression: after a door opens, visual model door.box can sit at the jamb.
 * Closed DWK still fills the doorway — combat LOS must use DWK AABB, not the
 * stale model box, or attacks pass through closed doors.
 */
import { describe, expect, it } from "@jest/globals";
import { Box3, Euler, Matrix4, Raycaster, Vector3 } from "@math";

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    raycaster: new Raycaster(),
    GameObjectManager: { GetObjectById: (): undefined => undefined },
    module: undefined as any,
  },
}));

import { composeDoorWalkmeshLocalToWorld } from "@engine/pathfinding/doorWalkmeshMatrix";
import { isStaticWalkClearDetailed } from "@engine/pathfinding/staticWalkBlockers";
import { isStaticWalkClearOnWalkMesh } from "@engine/pathfinding/staticWalkBlockersMesh";
import { hasVisualLos } from "@engine/pathfinding/visualLos";
import type { Area } from "@engine/module/area/Area";
import type { Door } from "@engine/module/door/Door";
import type { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import type { OdysseyFace3 } from "@engine/render/odyssey";

/**
 * Closed leaf with a wall the corridor pierces in 2D (local X=0 plane).
 * Needed for combat LOS personalSpace≈0.001 (radius floored to 0.05) —
 * a single offset face at y=-0.37 only blocks with large personal space.
 */
function makeClosedPiercingWok(): OdysseyWalkMesh {
  const vertices = [
    new Vector3(0, -0.5, 0),
    new Vector3(0, 0.5, 0),
    new Vector3(0, -0.5, 3.13),
    new Vector3(0, 0.5, 3.13),
    // Extra verts so world AABB still spans the doorway width
    new Vector3(-2.785, -0.37, 0),
    new Vector3(2.778, 0.48, 0),
  ];
  const surfacemat = { walk: false, walkCheck: true, label: "Nonwalk" };
  const face = {
    a: 0, b: 1, c: 3,
    surfacemat,
    walk: false,
    walkCheck: true,
    materialIndex: 7,
    walkIndex: 7,
    normal: new Vector3(-1, 0, 0),
  } as unknown as OdysseyFace3;
  const wok = {
    header: { position: new Vector3(0, 0, 0) },
    vertices,
    faces: [face],
    walkableFaces: [],
    matrixWorld: new Matrix4(),
    mat4: new Matrix4(),
  } as unknown as OdysseyWalkMesh;
  face.walkmesh = wok;
  return wok;
}

/** Open jamb leaf AABB — does not cover the closed doorway corridor. */
function makeStaleOpenPoseBox(doorPos: Vector3): Box3 {
  return new Box3(
    new Vector3(doorPos.x + 1.5, doorPos.y - 0.3, doorPos.z - 0.5),
    new Vector3(doorPos.x + 3.0, doorPos.y + 0.3, doorPos.z + 3.0),
  );
}

describe("closed door LOS with stale open-pose model box", () => {
  const doorPos = new Vector3(21.12, 20.713, -1.32);
  const doorRot = new Euler(0, 0, Math.PI / 2);

  function makeClosedDoor(): Door {
    const wok = makeClosedPiercingWok();
    composeDoorWalkmeshLocalToWorld(
      wok.matrixWorld,
      doorPos,
      doorRot,
      wok.header.position,
    );
    return {
      id: 42,
      position: doorPos,
      rotation: doorRot,
      facing: Math.PI / 2,
      // Bug repro: model AABB left at open jamb after close
      box: makeStaleOpenPoseBox(doorPos),
      isOpen: () => false,
      getWalkmeshForOpenState: () => wok,
      collisionManager: { walkmesh: wok },
    } as unknown as Door;
  }

  it("isStaticWalkClearDetailed blocks corridor despite stale door.box", () => {
    const door = makeClosedDoor();
    const area = {
      doors: [door],
      placeables: [],
      staticBlockerGridDirty: true,
    } as unknown as Area;
    // World Y crossing → local X crossing through wall at local x=0 (R_z π/2)
    const from = new Vector3(doorPos.x, doorPos.y + 1.0, doorPos.z);
    const to = new Vector3(doorPos.x, doorPos.y - 1.0, doorPos.z);

    const wok = door.getWalkmeshForOpenState!();
    expect(
      isStaticWalkClearOnWalkMesh(wok, from, to, {
        personalSpace: 0.001,
        faceStartIndex: 0,
      }).clear
    ).toBe(false);

    const result = isStaticWalkClearDetailed(area, from, to, {
      personalSpace: 0.001,
      skipMesh: true,
    });
    expect(result.clear).toBe(false);
    expect(result.blockingObjectId).toBe(door.id);
  });

  it("hasVisualLos is blocked by closed DWK despite stale door.box", () => {
    const door = makeClosedDoor();
    const area = {
      doors: [door],
      placeables: [],
      rooms: [],
      staticBlockerGridDirty: true,
    } as unknown as Area;
    const from = new Vector3(doorPos.x, doorPos.y + 1.0, doorPos.z);
    const to = new Vector3(doorPos.x, doorPos.y - 1.0, doorPos.z);
    expect(hasVisualLos(area, from, to, { eyeHeight: 1.5 })).toBe(false);
  });
});

describe("open door jamb still clears doorway", () => {
  it("OPEN2 with header.position does not block doorway corridor", () => {
    const doorPos = new Vector3(21.12, 20.713, -1.32);
    const headerPos = new Vector3(-2.78502, 0.0522412, 0);
    const vertices = [
      new Vector3(0, -0.42373, 0),
      new Vector3(0, 0.42373, 0),
      new Vector3(0, -0.42373, 3.1269),
      new Vector3(0, 0.42373, 3.1269),
    ];
    const surfacemat = { walk: false, walkCheck: true, label: "Nonwalk" };
    const face0 = {
      a: 1, b: 0, c: 2,
      surfacemat,
      walk: false,
      walkCheck: true,
      materialIndex: 7,
      walkIndex: 7,
      normal: new Vector3(-1, 0, 0),
    } as unknown as OdysseyFace3;
    const face1 = {
      a: 2, b: 3, c: 1,
      surfacemat,
      walk: false,
      walkCheck: true,
      materialIndex: 7,
      walkIndex: 7,
      normal: new Vector3(-1, 0, 0),
    } as unknown as OdysseyFace3;
    const wok = {
      header: { position: headerPos.clone() },
      vertices,
      faces: [face0, face1],
      walkableFaces: [],
      matrixWorld: new Matrix4(),
      mat4: new Matrix4(),
    } as unknown as OdysseyWalkMesh;
    face0.walkmesh = wok;
    face1.walkmesh = wok;

    const door = {
      id: 71,
      position: doorPos,
      rotation: new Euler(0, 0, Math.PI / 2),
      facing: Math.PI / 2,
      box: new Box3(
        new Vector3(20.99, 17.64, -1.4),
        new Vector3(21.25, 23.8, 1.7),
      ),
      isOpen: () => true,
      getWalkmeshForOpenState: () => wok,
      collisionManager: { walkmesh: wok },
    } as unknown as Door;

    const area = {
      doors: [door],
      placeables: [],
      staticBlockerGridDirty: true,
    } as unknown as Area;
    const from = new Vector3(doorPos.x - 0.25, doorPos.y + 0.4, doorPos.z);
    const to = new Vector3(doorPos.x - 0.25, doorPos.y - 0.4, doorPos.z);
    const result = isStaticWalkClearDetailed(area, from, to, {
      personalSpace: 0.4,
      skipMesh: true,
    });
    expect(result.clear).toBe(true);
  });
});

describe("destroyed door", () => {
  it("does not block the doorway once cut or bashed through", () => {
    const doorPos = new Vector3(-22.3, -9.1, 9.06);
    const door = {
      id: 88,
      position: doorPos,
      rotation: new Euler(0, 0, Math.PI / 4),
      facing: Math.PI / 4,
      box: new Box3(
        new Vector3(doorPos.x - 1.5, doorPos.y - 1.5, doorPos.z - 0.5),
        new Vector3(doorPos.x + 1.5, doorPos.y + 1.5, doorPos.z + 3),
      ),
      // DESTROYED has no walkmesh and is not an open state.
      isOpen: () => false,
      isPassable: () => true,
      getWalkmeshForOpenState: (): undefined => undefined,
      collisionManager: { walkmesh: undefined },
    } as unknown as Door;
    const area = {
      doors: [door],
      placeables: [],
      staticBlockerGridDirty: true,
    } as unknown as Area;
    const from = new Vector3(doorPos.x + 2, doorPos.y + 2, doorPos.z);
    const to = new Vector3(doorPos.x - 2, doorPos.y - 2, doorPos.z);

    const result = isStaticWalkClearDetailed(area, from, to, {
      personalSpace: 0.3,
      skipMesh: true,
    });
    expect(result.clear).toBe(true);

    (door as any).isPassable = () => false;
    (area as any).staticBlockerGridDirty = true;
    expect(isStaticWalkClearDetailed(area, from, to, { personalSpace: 0.3, skipMesh: true }).clear).toBe(false);
  });
});
