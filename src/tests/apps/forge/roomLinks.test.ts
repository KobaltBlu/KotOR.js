/**
 * @jest-environment node
 *
 * Room doorways open into whichever room has a doorway lying along them.
 */
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import { OdysseyModelUtility } from "@engine/odyssey/OdysseyModelUtility";
import { SurfaceMaterial } from "@engine/movement/SurfaceMaterial";
import { makeGridWalkmesh } from "../../engine/odyssey/walkmesh-test-utils";
import { doorwayKey, doorwaySnap, linkRooms, walkmeshDoorways } from "@apps/forge/module-editor/room/roomLinks";

const material = (label: string, walk: boolean) => Object.assign(new SurfaceMaterial(), { label, walk, lineOfSight: true });

/** A walkable 2×2 room at (x, y) whose edges along the given side are doorways into room `into`. */
function room(x: number, y: number, doorSide: 'left' | 'right' | null, into = 9): OdysseyWalkMesh {
  const wok = makeGridWalkmesh(2, x, y);
  for(let i = 0; i < wok.faces.length; i++) wok.setFaceWalkIndex(i, 1);
  wok.rebuild();
  for(const edge of wok.edges.values()){
    const s = edge.line.start, e = edge.line.end;
    const at = doorSide === 'right' ? x + 2 : x;
    if(doorSide && Math.abs(s.x - at) < 1e-6 && Math.abs(e.x - at) < 1e-6) edge.transition = into;
  }
  return wok;
}

const doorEdges = (wok: OdysseyWalkMesh) => [...wok.edges.entries()].filter(([, e]) => e.transition >= 0).map(([i]) => i);

describe("linkRooms", () => {
  let saved: SurfaceMaterial[];
  beforeAll(() => {
    saved = OdysseyModelUtility.SURFACEMATERIALS;
    OdysseyModelUtility.SURFACEMATERIALS = [material("NonWalk", false), material("Stone", true)];
  });
  afterAll(() => { OdysseyModelUtility.SURFACEMATERIALS = saved; });

  it("joins two rooms whose doorways meet, whatever room they named before", () => {
    const a = room(0, 0, 'right', 7), b = room(2, 0, 'left', 5);
    const result = linkRooms([
      { walkmesh: a, doorways: walkmeshDoorways(a) },
      { walkmesh: b, doorways: walkmeshDoorways(b) },
    ]);
    expect(doorEdges(a)).toHaveLength(2);
    expect([...result.changes[0].values()]).toEqual([1, 1]);
    expect([...result.changes[0].keys()].sort()).toEqual(doorEdges(a).sort());
    expect([...result.changes[1].values()]).toEqual([0, 0]);
    expect(result.doorways.every((d) => d.joins >= 0)).toBe(true);
  });

  it("walls off a doorway with nothing beyond it", () => {
    const a = room(0, 0, 'right', 1), b = room(5, 0, 'left', 0);
    const result = linkRooms([
      { walkmesh: a, doorways: walkmeshDoorways(a) },
      { walkmesh: b, doorways: walkmeshDoorways(b) },
    ]);
    expect([...result.changes[0].values()]).toEqual([-1, -1]);
    expect(result.doorways.every((d) => d.joins === -1)).toBe(true);
  });

  it("keeps a wall a wall where rooms touch without a doorway", () => {
    const a = room(0, 0, null), b = room(2, 0, 'left', 0);
    const result = linkRooms([
      { walkmesh: a, doorways: walkmeshDoorways(a) },
      { walkmesh: b, doorways: walkmeshDoorways(b) },
    ]);
    expect(result.changes[0].size).toBe(0);
    expect([...result.changes[1].values()]).toEqual([-1, -1]);
  });

  it("joins short doorway edges that stop a few millimetres apart", () => {
    // Rooms from different areas rarely line up to the millimetre; a short
    // doorway edge still meets its match when its ends overshoot a little.
    const a = room(0, 0, 'right', 7), b = room(2, 0, 'left', 5);
    const result = linkRooms([
      { walkmesh: a, doorways: walkmeshDoorways(a) },
      { walkmesh: b, doorways: walkmeshDoorways(b), offset: { x: 0, y: 0.004, z: 0 } },
    ]);
    expect([...result.changes[0].values()]).toEqual([1, 1]);
    expect([...result.changes[1].values()]).toEqual([0, 0]);
    // Half a metre of gap between the doorways is still no match.
    const apart = linkRooms([
      { walkmesh: a, doorways: walkmeshDoorways(a) },
      { walkmesh: b, doorways: walkmeshDoorways(b), offset: { x: 0.5, y: 0, z: 0 } },
    ]);
    expect(apart.doorways.filter((d) => d.room === 0).every((d) => d.joins === -1)).toBe(true);
  });

  it("follows the room order and an unbaked move", () => {
    const filler = room(50, 50, null);
    const a = room(0, 0, 'right', 0), b = room(10, 0, 'left', 0);
    const doorways = walkmeshDoorways(b);
    const result = linkRooms([
      { walkmesh: filler, doorways: walkmeshDoorways(filler) },
      { walkmesh: b, doorways, offset: { x: -8, y: 0, z: 0 } },
      { walkmesh: a, doorways: walkmeshDoorways(a) },
    ]);
    expect([...result.changes[2].values()]).toEqual([1, 1]);
    expect([...result.changes[1].values()]).toEqual([2, 2]);
  });

  it("still knows a doorway that was walled off", () => {
    const a = room(0, 0, 'right', 1);
    const doorways = walkmeshDoorways(a);
    for(const e of a.edges.values()) e.transition = -1;
    const b = room(2, 0, 'left', 0);
    const result = linkRooms([
      { walkmesh: a, doorways },
      { walkmesh: b, doorways: walkmeshDoorways(b) },
    ]);
    expect([...result.changes[0].values()]).toEqual([1, 1]);
    expect(doorwayKey(4, 1)).toBe("1_4");
  });

  it("snaps a dragged room's doorway onto a matching one nearby", () => {
    const a = room(0, 0, 'right', 1), b = room(10, 0, 'left', 0);
    const fixed = linkRooms([
      { walkmesh: a, doorways: walkmeshDoorways(a) },
      { walkmesh: b, doorways: walkmeshDoorways(b) },
    ]).doorways.filter((d) => d.room === 0);
    // Dragged to 0.6 m short of meeting and a little off to the side.
    const move = doorwaySnap({ walkmesh: b, doorways: walkmeshDoorways(b), offset: { x: -7.4, y: 0.3, z: 0 } }, fixed);
    expect(move?.x).toBeCloseTo(-0.6);
    expect(move?.y).toBeCloseTo(-0.3);
    expect(doorwaySnap({ walkmesh: b, doorways: walkmeshDoorways(b), offset: { x: -5, y: 0, z: 0 } }, fixed)).toBeNull();
  });

  it("lifts or lowers a dragged room from another floor height to meet the doorway", () => {
    const a = room(0, 0, 'right', 1), b = room(10, 0, 'left', 0);
    const fixed = linkRooms([
      { walkmesh: a, doorways: walkmeshDoorways(a) },
      { walkmesh: b, doorways: walkmeshDoorways(b) },
    ]).doorways.filter((d) => d.room === 0);
    // A room whose floor stands 1.28 m lower, as rooms from different areas do.
    const move = doorwaySnap({ walkmesh: b, doorways: walkmeshDoorways(b), offset: { x: -7.6, y: 0, z: -1.28 } }, fixed);
    expect(move?.x).toBeCloseTo(-0.4);
    expect(move?.z).toBeCloseTo(1.28);
    // A doorway on another deck altogether is left alone.
    expect(doorwaySnap({ walkmesh: b, doorways: walkmeshDoorways(b), offset: { x: -7.6, y: 0, z: -4 } }, fixed)).toBeNull();
  });
});
