/**
 * A walk line whose endpoints sit a little below the walk surface still finds
 * the faces under it (TSL 002EBO: hull path points carry their graph node's
 * height, ~0.3 m under the sloped hull, and every plot through them failed).
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Box3, Triangle, Vector3 } from "@math";

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    GameObjectManager: { GetObjectById: (): undefined => undefined },
    module: undefined as any,
  },
}));

jest.mock("@engine/pathfinding/static-walk-blockers", () => ({
  isStaticWalkClearDetailed: () => ({ clear: true }),
}));

jest.mock("@engine/pathfinding/clipped-line-segment", () => ({
  clippedLineSegmentWalkable: () => ({ ok: true, clearPoint: new Vector3(), clearT: 1 }),
}));

jest.mock("@engine/pathfinding/creature-capsule-clear", () => ({
  isCreatureCapsuleClear: () => ({ clear: true }),
}));

import { hasWalkLineClear, WalkLineHitCode } from "@engine/pathfinding/walk-line-clear";
import type { Area } from "@engine/module/Area";

/** A flat walk face over an XY rectangle at height z. */
function face(minX: number, maxX: number, z: number){
  return {
    walk: true,
    box: new Box3(new Vector3(minX, -5, z), new Vector3(maxX, 5, z)),
    triangle: new Triangle(new Vector3(minX, -50, z), new Vector3(maxX + 50, 5, z), new Vector3(minX, 50, z)),
    pointInFace2d: (p: Vector3) => p.x >= minX && p.x <= maxX && p.y >= -5 && p.y <= 5,
  };
}

describe("hasWalkLineClear height band", () => {
  it("finds the walk face above endpoints that sit under the surface", () => {
    const hull = face(0, 5, 9.1);
    // Another face inside the query box keeps the candidate list non-empty.
    const nearby = face(-5, 0.45, 8.8);
    const faces = [hull, nearby];
    const area = {
      walkFaces: faces,
      rooms: [],
      isPointWalkable: () => true,
      getWalkCandidatesForBox: (box: Box3, out: { faces: any[]; edges: any[]; rooms: any[] }) => {
        out.faces.length = 0;
        out.edges.length = 0;
        out.rooms.length = 0;
        for(const f of faces) if(f.box.intersectsBox(box)) out.faces.push(f);
        return out;
      },
    } as unknown as Area;

    const hit = hasWalkLineClear(area, new Vector3(0.5, 0, 8.8), new Vector3(2, 0, 8.8), {
      personalSpace: 0,
      checkCreatures: false,
      skipRoomCheck: true,
    });

    expect(hit.code).toBe(WalkLineHitCode.Ok);
    expect(hit.ok).toBe(true);
  });
});
