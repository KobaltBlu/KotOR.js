/**
 * A walk line may not cut round the end of a ledge (a wall edge with walkable
 * ground on both sides) closer than the mover's personal space (TSL 002EBO:
 * paths grazed the end of the lift platform's edge and T3-M4 pressed against
 * it short of the waypoint beyond).
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Line3, Vector3 } from "@math";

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

import { hasWalkLineClear } from "@engine/pathfinding/walk-line-clear";
import type { Area } from "@engine/module/Area";

/** A wall edge along y=0 from x=0 to x=4, facing +y. */
function edge(){
  return {
    transition: -1,
    line: new Line3(new Vector3(0, 0, 0), new Vector3(4, 0, 0)),
    normal: new Vector3(0, 1, 0),
  };
}

/** Walkable everywhere, or only north of y=0 when `wallBehind`. */
function makeArea(wallBehind: boolean){
  const edges = [edge()];
  return {
    walkFaces: [{ pointInFace2d: () => false }],
    rooms: [],
    isPointWalkable: (p: Vector3) => !wallBehind || p.y >= 0,
    getWalkCandidatesForBox: (_box: unknown, out: { faces: any[]; edges: any[]; rooms: any[] }) => {
      out.faces.length = 0;
      out.edges.length = 0;
      out.rooms.length = 0;
      out.edges.push(...edges);
      return out;
    },
  } as unknown as Area;
}

const opts = { personalSpace: 0.4, checkCreatures: false, skipRoomCheck: true, ledgeClearance: true };

describe("hasWalkLineClear ledge ends", () => {
  it("blocks a line cutting round a ledge's end within personal space", () => {
    const hit = hasWalkLineClear(makeArea(false), new Vector3(4.5, -0.6, 0), new Vector3(3.6, 0.6, 0), opts);
    expect(hit.ok).toBe(false);
  });

  it("allows a line round the end with room to spare", () => {
    const hit = hasWalkLineClear(makeArea(false), new Vector3(4.6, -0.6, 0), new Vector3(4.6, 0.6, 0), opts);
    expect(hit.ok).toBe(true);
  });

  it("allows a line that stays on one side of the ledge", () => {
    const hit = hasWalkLineClear(makeArea(false), new Vector3(4.6, 0.2, 0), new Vector3(3, 0.35, 0), opts);
    expect(hit.ok).toBe(true);
  });

  it("leaves an ordinary wall's end to the side probes", () => {
    // Non-walk ground behind the edge: not a ledge, so the end rule is off
    // (the line stays on walkable ground east of the wall's end).
    const area = makeArea(true);
    (area as any).isPointWalkable = (p: Vector3) => p.y >= 0 || p.x > 4;
    const hit = hasWalkLineClear(area, new Vector3(4.5, -0.6, 0), new Vector3(4.3, 0.6, 0), opts);
    expect(hit.ok).toBe(true);
  });

  it("does not stop a mover checking its next hop", () => {
    // The ledge is walkable ground: only path shaping keeps clear of its end.
    const hit = hasWalkLineClear(makeArea(false), new Vector3(4.5, -0.6, 0), new Vector3(3.6, 0.6, 0), { ...opts, ledgeClearance: false });
    expect(hit.ok).toBe(true);
  });
});
