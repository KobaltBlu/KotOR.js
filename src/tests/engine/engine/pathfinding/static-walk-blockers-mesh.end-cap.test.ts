/**
 * A creature that brushes the end of a blocking walkmesh edge gets a contact
 * normal pointing away from that end, so it can slide round the corner
 * (TSL 002EBO: T3-M4 stood wedged at the end of a hull edge until the move
 * timed out and teleported it).
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));

import { isStaticWalkClearOnAreaMesh } from "@engine/pathfinding/static-walk-blockers-mesh";
import { createWalkHitInfo } from "@engine/pathfinding/walk-hit-info";

function blockingFace(verts: Vector3[], normal: Vector3){
  return {
    walk: false,
    surfacemat: { walkCheck: true, walk: false },
    a: 0, b: 1, c: 2,
    walkmesh: { vertices: verts },
    normal,
    pointInFace2d: () => false,
  } as any;
}

describe("static walk blocker end-cap normal", () => {
  it("contact past the end of an edge pushes away from that end", () => {
    // Edge from (0,0) to (4,0); the face hangs south of it, its normal points
    // south (as the sloped hull skirt does).
    const face = blockingFace(
      [new Vector3(0, 0, 0), new Vector3(4, 0, 0), new Vector3(2, -2, -1)],
      new Vector3(0.02, -0.9998, 0),
    );
    const area = { getWalkCandidatesForBox: () => ({ faces: [face] }), rooms: [{}] } as any;
    const hit = createWalkHitInfo();

    // West of the edge's end, stepping east-northeast into the end cap.
    const from = new Vector3(-0.45, 0, 0);
    const to = new Vector3(-0.36, 0.04, 0);
    const result = isStaticWalkClearOnAreaMesh(area, from, to, {
      personalSpace: 0.4,
      softClearStartOverlap: true,
      hit,
    });

    expect(result.clear).toBe(false);
    expect(hit.normal.x).toBeLessThan(-0.9);
  });

  it("contact along the edge keeps the face's normal", () => {
    const face = blockingFace(
      [new Vector3(0, 0, 0), new Vector3(4, 0, 0), new Vector3(2, -2, -1)],
      new Vector3(0, -1, 0),
    );
    const area = { getWalkCandidatesForBox: () => ({ faces: [face] }), rooms: [{}] } as any;
    const hit = createWalkHitInfo();

    const result = isStaticWalkClearOnAreaMesh(area, new Vector3(2, -0.5, 0), new Vector3(2, -0.35, 0), {
      personalSpace: 0.4,
      softClearStartOverlap: true,
      hit,
    });

    expect(result.clear).toBe(false);
    expect(hit.normal.y).toBeLessThan(-0.9);
  });
});
