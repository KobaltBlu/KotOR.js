/**
 * The blocking-face index must only skip work: every step it lets through
 * without collecting faces is one the full check calls clear as well.
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Box3, Triangle, Vector3 } from "@math";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/render/odyssey", () => ({ OdysseyFace3: class {}, OdysseyModel3D: class {}, OdysseyObject3D: class {} }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/nwscript/NWScriptInstance", () => ({ NWScriptInstance: class {} }));
jest.mock("@engine/render/FollowerCamera", () => ({ FollowerCamera: {} }));

import { Area } from "@engine/module/area/Area";
import { findWalkableAttachmentAt } from "@engine/movement/areaMovementQueries";
import { probeDriveStepClear } from "@engine/pathfinding/driveStepClear";
import { noteWalkmeshGeometryChanged } from "@engine/pathfinding/WalkFaceGrid";

const FLOOR = { walk: true, walkCheck: false };
const WALL = { walk: false, walkCheck: true };

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

class Face {
  triangle: Triangle;
  normal = new Vector3(0, 0, 1);
  adjacentWalkableFaces = {};
  aabb: Box3;
  constructor(public walkmesh: any, public a: number, public b: number, public c: number, public surfacemat: any) {
    const v = walkmesh.vertices;
    this.triangle = new Triangle(v[a], v[b], v[c]);
    this.aabb = new Box3().makeEmpty().expandByPoint(v[a]).expandByPoint(v[b]).expandByPoint(v[c]);
  }
  get walk() { return this.surfacemat.walk; }
  pointInFace2d(p: Vector3): boolean {
    const v = this.walkmesh.vertices, s = (q: any, r: any) => (p.x - r.x) * (q.y - r.y) - (q.x - r.x) * (p.y - r.y);
    const d = [s(v[this.a], v[this.b]), s(v[this.b], v[this.c]), s(v[this.c], v[this.a])];
    return !(d.some((x) => x < 0) && d.some((x) => x > 0));
  }
}

/** A room of 1 m floor squares, some of them blocked. */
function makeRoom(random: () => number, left: number, blocked: number) {
  const walkmesh: any = { vertices: [], faces: [], walkableFaces: [], renderRevision: 0, geometryVersion: 0, box: new Box3().makeEmpty() };
  for (let x = 0; x < 16; x++) for (let y = 0; y < 16; y++) {
    const at = walkmesh.vertices.length;
    for (const [dx, dy] of [[0, 0], [1, 0], [1, 1], [0, 1]]) walkmesh.vertices.push(new Vector3(left + x + dx, y + dy, 0));
    const surface = random() < blocked ? WALL : FLOOR;
    walkmesh.faces.push(new Face(walkmesh, at, at + 1, at + 2, surface), new Face(walkmesh, at, at + 2, at + 3, surface));
  }
  walkmesh.walkableFaces = walkmesh.faces.filter((f: Face) => f.walk);
  for (const v of walkmesh.vertices) walkmesh.box.expandByPoint(v);
  walkmesh.getFacesInBox = jest.fn((box: Box3, out: any[] = []) => {
    out.length = 0;
    for (const f of walkmesh.faces) if (f.aabb.intersectsBox(box)) out.push(f);
    return out;
  });
  return { collisionManager: { walkmesh } } as any;
}

function makeArea(rooms: any[]): any {
  const area = Object.create(Area.prototype) as any;
  Object.assign(area, { rooms, doors: [], placeables: [], frameWalkCandidateCache: new Map(), _walkCandidateFaceScratch: [], _walkCandidateEdgeScratch: [] });
  return area;
}

/** The same area without the index: always the full check. */
const plain = (area: any) => { const a = makeArea(area.rooms); a.hasBlockingWalkFaceNear = undefined; return a; };
const outcome = (r: any) => JSON.parse(JSON.stringify([r.clear, r.clearT, r.clearPoint, r.code, r.clear ? null : r.normal, r.blockingObjectId]));

describe("blocking face index", () => {
  it("gives every step the full check's answer, and skips collecting in the open", () => {
    const random = rng(7);
    const area = makeArea([makeRoom(random, 0, 0.03), makeRoom(random, 16, 0.03)]), full = plain(area);
    // The faces are not linked up here, so leave the floor-edge clip out of it.
    area.walkFaces = full.walkFaces = [];
    let clear = 0, blocked = 0, skipped = 0;
    for (let i = 0; i < 1500; i++) {
      const from = new Vector3(random() * 32, random() * 16, 0), turn = random() * 7, len = random() * 0.4;
      const to = new Vector3(from.x + Math.cos(turn) * len, from.y + Math.sin(turn) * len, 0);
      const options = { personalSpace: 0.2 + random() * 0.6, softClearStartOverlap: random() < 0.5 };
      const expected = outcome(probeDriveStepClear(full, from, to, options));
      const gather = area.rooms.map((r: any) => r.collisionManager.walkmesh.getFacesInBox);
      gather.forEach((g: any) => g.mockClear());
      expect(outcome(probeDriveStepClear(area, from, to, options))).toEqual(expected);
      if (expected[0]) clear++; else blocked++;
      if (gather.every((g: any) => !g.mock.calls.length)) skipped++;
    }
    expect(clear).toBeGreaterThan(300);
    expect(blocked).toBeGreaterThan(100);
    expect(skipped).toBeGreaterThan(300);
  });

  it("notices a face made solid, a moved wall and a swapped walkmesh", () => {
    const room = makeRoom(rng(1), 0, 0), area = makeArea([room]), walkmesh = room.collisionManager.walkmesh;
    const near = () => area.hasBlockingWalkFaceNear(4.2, 4.2, 4.8, 4.8);
    expect(near()).toBe(false);
    walkmesh.faces.filter((f: Face) => f.aabb.min.x === 4 && f.aabb.min.y === 4).forEach((f: Face) => { f.surfacemat = WALL; });
    walkmesh.renderRevision++;
    noteWalkmeshGeometryChanged();
    expect(near()).toBe(true);
    for (const v of walkmesh.vertices) v.x += 50;
    walkmesh.renderRevision++;
    noteWalkmeshGeometryChanged();
    expect(near()).toBe(false);
    expect(area.hasBlockingWalkFaceNear(54.2, 4.2, 54.8, 4.8)).toBe(true);
    room.collisionManager.walkmesh = makeRoom(rng(1), 0, 1).collisionManager.walkmesh;
    noteWalkmeshGeometryChanged();
    expect(near()).toBe(true);
    area.rooms = [];
    expect(near()).toBe(false);
  });

  it("finds the same ground face as reading the list from the front", () => {
    const random = rng(3), rooms = [makeRoom(random, 0, 0.2), makeRoom(random, 15.5, 0.2)], area = makeArea(rooms);
    const scan = (room: any, p: Vector3) => room.collisionManager.walkmesh.walkableFaces.find((f: Face) => f.pointInFace2d(p));
    for (let i = 0; i < 600; i++) {
      // Every third point sits right on a corner shared by several faces.
      const p = i % 3 ? new Vector3(random() * 33 - 1, random() * 17, 0) : new Vector3(Math.floor(random() * 32), Math.floor(random() * 16), 0);
      const prefer = rooms[i % 2], other = rooms[1 - i % 2];
      const face = scan(prefer, p) ?? scan(other, p);
      expect(findWalkableAttachmentAt(area, p, prefer)?.face).toBe(face);
    }
  });
});
