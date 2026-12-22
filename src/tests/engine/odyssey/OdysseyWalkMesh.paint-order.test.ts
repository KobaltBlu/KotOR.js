/**
 * @jest-environment node
 *
 * A painted walkmesh is written with its walkable faces first, as the game
 * reads it: the adjacency table covers the first faces only.
 */
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { BinaryReader } from "@core/binary/BinaryReader";
import { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import { OdysseyModelUtility } from "@engine/odyssey/OdysseyModelUtility";
import { SurfaceMaterial } from "@engine/movement/SurfaceMaterial";
import { Vector3 } from "@math";
import { makeGridWalkmesh as makeGrid } from "../../helpers/gridWalkmesh";

/** A grid walkmesh with the header a file read gives it, so it can be written. */
function makeGridWalkmesh(n: number): OdysseyWalkMesh {
  const wok = makeGrid(n);
  Object.assign(wok.header, { fileType: "BWM ", version: "V1.0", position: new Vector3() });
  for(const key of ["relativeUsePosition1", "relativeUsePosition2", "absoluteUsePosition1", "absoluteUsePosition2"]){
    (wok as any)[key] = new Vector3();
  }
  return wok;
}

const material = (label: string, walk: boolean) => Object.assign(new SurfaceMaterial(), { label, walk, lineOfSight: true });

describe("OdysseyWalkMesh painted export", () => {
  let saved: SurfaceMaterial[];
  beforeAll(() => {
    saved = OdysseyModelUtility.SURFACEMATERIALS;
    OdysseyModelUtility.SURFACEMATERIALS = [material("NonWalk", false), material("Stone", true)];
  });
  afterAll(() => { OdysseyModelUtility.SURFACEMATERIALS = saved; });

  it("moves faces made walkable ahead of the rest and keeps their neighbours", () => {
    const wok = makeGridWalkmesh(2);
    expect(wok.walkableFaces).toHaveLength(0);
    // The two halves of one cell, sharing its diagonal.
    const [a, b] = [wok.faces[4], wok.faces[5]];
    const corners = (f: { a: number; b: number; c: number }) => [f.a, f.b, f.c];
    const cornersA = corners(a), cornersB = corners(b);
    wok.setFaceWalkIndex(4, 1);
    wok.setFaceWalkIndex(5, 1);

    const read = new OdysseyWalkMesh(new BinaryReader(wok.toExportBuffer()));
    expect(read.faces).toHaveLength(8);
    expect(read.walkTypes.slice(0, 2)).toEqual([1, 1]);
    expect(read.walkTypes.slice(2).every((t) => t === 0)).toBe(true);
    expect(corners(read.faces[0])).toEqual(cornersA);
    expect(corners(read.faces[1])).toEqual(cornersB);
    // Each walkable face names the other across their shared edge.
    expect(read.walkableFaces).toHaveLength(2);
    expect(read.faces[0].adjacent.filter((i: number) => i >= 0)).toEqual([1]);
    expect(read.faces[1].adjacent.filter((i: number) => i >= 0)).toEqual([0]);
  });

  it("leaves a walkmesh that is already in order as it was", () => {
    const wok = makeGridWalkmesh(2);
    for(let i = 0; i < 3; i++) wok.setFaceWalkIndex(i, 1);
    const before = wok.faces.slice();
    wok.toExportBuffer();
    expect(wok.faces).toEqual(before);
  });
});
