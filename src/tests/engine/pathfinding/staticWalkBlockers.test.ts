/**
 * @jest-environment node
 */
import { describe, expect, it, jest, beforeEach } from "@jest/globals";
import { Box3, Matrix4, Vector3 } from "@math";

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    GameObjectManager: { GetObjectById: (): undefined => undefined },
    module: undefined as any,
  },
}));

const isStaticWalkClearOnWalkMeshMock = jest.fn((..._args: any[]) => ({ clear: true }));
const walkMeshHasStartOverlapMock = jest.fn(() => false);

jest.mock("@engine/pathfinding/staticWalkBlockersMesh", () => ({
  isStaticWalkClearOnWalkMesh: (...args: unknown[]) =>
    isStaticWalkClearOnWalkMeshMock(...(args as Parameters<typeof isStaticWalkClearOnWalkMeshMock>)),
  isStaticWalkClearOnAreaMesh: () => ({ clear: true }),
  walkMeshHasStartOverlap: (...args: unknown[]) =>
    walkMeshHasStartOverlapMock(...(args as Parameters<typeof walkMeshHasStartOverlapMock>)),
}));

import { isStaticWalkClearDetailed } from "@engine/pathfinding/staticWalkBlockers";
import type { Area } from "@engine/module/area/Area";
import type { Door } from "@engine/module/door/Door";

function makeDoor(opts: {
  open: boolean;
  faces?: number;
  id?: number;
}): Door {
  const position = new Vector3(0, 0, 0);
  const box = new Box3(
    new Vector3(-1, -0.2, 0),
    new Vector3(1, 0.2, 2),
  );
  const faces = opts.faces
    ? Array.from({ length: opts.faces }, () => ({}))
    : [];
  const wok = faces.length
    ? { faces, edges: new Map() }
    : undefined;
  return {
    id: opts.id ?? 1,
    position,
    facing: 0,
    box,
    isOpen: () => opts.open,
    getWalkmeshForOpenState: () => wok,
    collisionManager: { walkmesh: wok },
  } as unknown as Door;
}

function makePlaceable(opts: {
  id: number;
  x: number;
  y: number;
  faces?: number;
}): any {
  const half = 0.5;
  const faces = opts.faces
    ? Array.from({ length: opts.faces }, () => ({}))
    : [{}, {}];
  return {
    id: opts.id,
    isStatic: () => true,
    position: new Vector3(opts.x, opts.y, 0),
    box: new Box3(
      new Vector3(opts.x - half, opts.y - half, 0),
      new Vector3(opts.x + half, opts.y + half, 1),
    ),
    collisionMatrixDirty: false,
    syncWalkmeshMatrix: jest.fn(),
    collisionManager: {
      walkmesh: {
        faces,
        matrixWorld: new Matrix4(),
        mat4: new Matrix4(),
      },
    },
  };
}

describe("isStaticWalkClearDetailed door open mesh", () => {
  beforeEach(() => {
    isStaticWalkClearOnWalkMeshMock.mockReset();
    isStaticWalkClearOnWalkMeshMock.mockReturnValue({ clear: true });
    walkMeshHasStartOverlapMock.mockReset();
    walkMeshHasStartOverlapMock.mockReturnValue(false);
  });

  it("open door with empty/missing wok does not facing-plane block", () => {
    const door = makeDoor({ open: true, faces: 0 });
    const area = {
      doors: [door],
      placeables: [],
      staticBlockerGridDirty: true,
    } as unknown as Area;
    const from = new Vector3(0, -2, 0);
    const to = new Vector3(0, 2, 0);
    const result = isStaticWalkClearDetailed(area, from, to, { skipMesh: true });
    expect(result.clear).toBe(true);
  });

  it("closed door with no wok uses facing-plane and can block", () => {
    const door = makeDoor({ open: false, faces: 0 });
    const area = {
      doors: [door],
      placeables: [],
      staticBlockerGridDirty: true,
    } as unknown as Area;
    // Facing 0 → normal along +X; cross from −X to +X through the door box
    const from = new Vector3(-2, 0, 0);
    const to = new Vector3(2, 0, 0);
    const result = isStaticWalkClearDetailed(area, from, to, { skipMesh: true });
    expect(result.clear).toBe(false);
    expect(result.blockingObjectId).toBe(door.id);
  });
});

describe("isStaticWalkClearDetailed static placeables", () => {
  beforeEach(() => {
    isStaticWalkClearOnWalkMeshMock.mockReset();
    isStaticWalkClearOnWalkMeshMock.mockReturnValue({ clear: true });
    walkMeshHasStartOverlapMock.mockReset();
    walkMeshHasStartOverlapMock.mockReturnValue(false);
  });

  it("static placeable without surface wok does not AABB-block", () => {
    const plc = {
      id: 301,
      isStatic: () => true,
      box: new Box3(
        new Vector3(-0.5, -0.5, 0),
        new Vector3(0.5, 0.5, 1),
      ),
      position: new Vector3(0, 0, 0),
      collisionManager: { walkmesh: undefined as any },
    };
    const area = {
      doors: [],
      placeables: [plc],
      staticBlockerGridDirty: true,
    } as unknown as Area;
    const from = new Vector3(-2, 0, 0);
    const to = new Vector3(2, 0, 0);
    const result = isStaticWalkClearDetailed(area, from, to, { skipMesh: true });
    expect(result.clear).toBe(true);
  });

  it("skips far placeable mesh tests via spatial grid", () => {
    const near = makePlaceable({ id: 1, x: 0, y: 0 });
    const far = makePlaceable({ id: 2, x: 100, y: 100 });
    const area = {
      doors: [],
      placeables: [near, far],
      staticBlockerGridDirty: true,
    } as unknown as Area;
    const from = new Vector3(-2, 0, 0);
    const to = new Vector3(2, 0, 0);
    isStaticWalkClearDetailed(area, from, to, { skipMesh: true });
    // Only the near placeable's wok should be mesh-tested.
    expect(isStaticWalkClearOnWalkMeshMock).toHaveBeenCalledTimes(1);
    expect(isStaticWalkClearOnWalkMeshMock.mock.calls[0][0]).toBe(
      near.collisionManager.walkmesh
    );
  });

  it("onlyObjectId tests a single placeable", () => {
    const near = makePlaceable({ id: 10, x: 0, y: 0 });
    const other = makePlaceable({ id: 11, x: 1, y: 0 });
    const area = {
      doors: [],
      placeables: [near, other],
      staticBlockerGridDirty: true,
    } as unknown as Area;
    const from = new Vector3(-2, 0, 0);
    const to = new Vector3(2, 0, 0);
    isStaticWalkClearDetailed(area, from, to, {
      skipMesh: true,
      onlyObjectId: 10,
    });
    expect(isStaticWalkClearOnWalkMeshMock).toHaveBeenCalledTimes(1);
    expect(isStaticWalkClearOnWalkMeshMock.mock.calls[0][0]).toBe(
      near.collisionManager.walkmesh
    );
  });

  it("skips syncWalkmeshMatrix when walkmeshMatrixDirty is false", () => {
    const plc = makePlaceable({ id: 5, x: 0, y: 0 });
    plc.walkmeshMatrixDirty = false;
    const area = {
      doors: [],
      placeables: [plc],
      staticBlockerGridDirty: true,
    } as unknown as Area;
    isStaticWalkClearDetailed(
      area,
      new Vector3(-2, 0, 0),
      new Vector3(2, 0, 0),
      { skipMesh: true }
    );
    expect(plc.syncWalkmeshMatrix).not.toHaveBeenCalled();
  });
});

describe("isStaticWalkClearDetailed height band (line of sight)", () => {
  beforeEach(() => {
    isStaticWalkClearOnWalkMeshMock.mockReset();
    // Any placeable that gets mesh-tested blocks.
    isStaticWalkClearOnWalkMeshMock.mockReturnValue({ clear: false });
    walkMeshHasStartOverlapMock.mockReset();
    walkMeshHasStartOverlapMock.mockReturnValue(false);
  });

  function withVertsZ(plc: any, zs: number[]){
    plc.collisionManager.walkmesh.vertices = zs.map((z, i) => ({ x: i * 0.1, y: 0, z }));
    return plc;
  }

  function areaWith(plc: any): Area {
    return {
      doors: [],
      placeables: [plc],
      staticBlockerGridDirty: true,
    } as unknown as Area;
  }

  const from = new Vector3(-2, 0, 0);
  const to = new Vector3(2, 0, 0);

  it("a flat (floor-level) collision mesh does not block an eye-level band", () => {
    const desk = withVertsZ(makePlaceable({ id: 401, x: 0, y: 0 }), [0, 0, 0]);
    const result = isStaticWalkClearDetailed(areaWith(desk), from, to, {
      skipMesh: true,
      zBand: { min: 1.5, max: 1.5 },
    });
    expect(result.clear).toBe(true);
    expect(isStaticWalkClearOnWalkMeshMock).not.toHaveBeenCalled();
  });

  it("a mesh spanning the band is still tested and blocks", () => {
    const crate = withVertsZ(makePlaceable({ id: 402, x: 0, y: 0 }), [0, 2.5]);
    const result = isStaticWalkClearDetailed(areaWith(crate), from, to, {
      skipMesh: true,
      zBand: { min: 1.5, max: 1.5 },
    });
    expect(result.clear).toBe(false);
    expect(result.blockingObjectId).toBe(402);
  });

  it("without a band (walking) the flat mesh is still tested", () => {
    const desk = withVertsZ(makePlaceable({ id: 403, x: 0, y: 0 }), [0, 0, 0]);
    const result = isStaticWalkClearDetailed(areaWith(desk), from, to, { skipMesh: true });
    expect(result.clear).toBe(false);
  });
});
