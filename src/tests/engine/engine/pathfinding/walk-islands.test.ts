/**
 * A walkable patch of a room walkmesh that nothing joins to the floor (the
 * slab a corpse lies on in the TSL 101PER morgue) is an island: a walker on
 * the floor cannot plan onto it, so a use point there must move off it.
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import { isStrandedWalkGoal, isWalkIslandFace, nearestPointOnWalkerPart } from "@engine/pathfinding/walk-islands";
import { Triangle, Vector3 } from "@math";

function room(adjacency: number[][], transitionFaces: number[] = []){
  const walkmesh: any = { walkableFaces: [], edges: new Map(), geometryVersion: 0 };
  walkmesh.walkableFaces = adjacency.map((adjacent) => ({ adjacent, walkmesh }));
  transitionFaces.forEach((f, i) => {
    walkmesh.edges.set(i, { transition: 7, face: walkmesh.walkableFaces[f] });
  });
  return walkmesh.walkableFaces;
}

describe("walk islands", () => {
  // Floor 0-1-2 (exit on face 0) and a slab top 3-4 joined to nothing.
  const faces = room([[1, -1, -1], [0, 2, -1], [1, -1, -1], [4, -1, -1], [3, -1, -1]], [0]);

  it("marks the slab top as an island and the floor not", () => {
    expect(isWalkIslandFace(faces[3])).toBe(true);
    expect(isWalkIslandFace(faces[4])).toBe(true);
    expect(isWalkIslandFace(faces[1])).toBe(false);
  });

  it("strands a goal on the slab for a walker on the floor", () => {
    expect(isStrandedWalkGoal(faces[3], faces[2])).toBe(true);
  });

  it("does not strand a goal on the walker's own island or on the floor", () => {
    expect(isStrandedWalkGoal(faces[4], faces[3])).toBe(false);
    expect(isStrandedWalkGoal(faces[2], faces[0])).toBe(false);
  });

  it("treats the largest part of a room without exits as its floor", () => {
    const f = room([[1, -1, -1], [0, 2, -1], [1, -1, -1], [-1, -1, -1]]);
    expect(isWalkIslandFace(f[0])).toBe(false);
    expect(isWalkIslandFace(f[3])).toBe(true);
  });

  it("keeps a separate part with its own exit", () => {
    const f = room([[1, -1, -1], [0, -1, -1], [-1, -1, -1]], [2]);
    expect(isWalkIslandFace(f[2])).toBe(false);
  });

  it("finds the closest point on the walker's part of the room", () => {
    // Floor strip x 0..4 (faces 0-1) and a pit island x 6..8 (faces 2-3).
    const tri = (a: number[], b: number[], c: number[]) =>
      new Triangle(new Vector3(a[0], a[1], 0), new Vector3(b[0], b[1], 0), new Vector3(c[0], c[1], 0));
    const f = room([[1, -1, -1], [0, -1, -1], [3, -1, -1], [2, -1, -1]], [0]);
    f[0].triangle = tri([0, 0], [4, 0], [4, 2]);
    f[1].triangle = tri([0, 0], [4, 2], [0, 2]);
    f[2].triangle = tri([6, 0], [8, 0], [8, 2]);
    f[3].triangle = tri([6, 0], [8, 2], [6, 2]);
    const out = new Vector3();
    expect(nearestPointOnWalkerPart(f[1], new Vector3(7, 1, 0), out)).toBe(true);
    expect(out.x).toBeCloseTo(4);
    expect(out.y).toBeCloseTo(1);
  });

  it("finds nothing without a walker face", () => {
    expect(nearestPointOnWalkerPart(undefined, new Vector3(), new Vector3())).toBe(false);
  });
});
