/**
 * @jest-environment node
 *
 * Moving a room walkmesh: every point, face plane and edge moves with it,
 * and the written file reads back where it was moved to.
 */
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals";
import { BinaryReader } from "@core/binary/BinaryReader";
import { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import { OdysseyModelUtility } from "@engine/odyssey/OdysseyModelUtility";
import { SurfaceMaterial } from "@engine/movement/SurfaceMaterial";
import { Vector3 } from "@math";
import { makeGridWalkmesh as makeGrid } from "./walkmesh-test-utils";

function makeWalkableGrid(n: number): OdysseyWalkMesh {
  const wok = makeGrid(n, 0, 0, (x, y) => 0.1 * x + 0.05 * y);
  Object.assign(wok.header, { fileType: "BWM ", version: "V1.0", position: new Vector3() });
  for(const key of ["relativeUsePosition1", "relativeUsePosition2", "absoluteUsePosition1", "absoluteUsePosition2"]){
    (wok as any)[key] = new Vector3();
  }
  for(let i = 0; i < wok.faces.length; i++) wok.setFaceWalkIndex(i, 1);
  wok.rebuild();
  return wok;
}

const material = (label: string, walk: boolean) => Object.assign(new SurfaceMaterial(), { label, walk, lineOfSight: true });

describe("OdysseyWalkMesh.translate", () => {
  let saved: SurfaceMaterial[];
  beforeAll(() => {
    saved = OdysseyModelUtility.SURFACEMATERIALS;
    OdysseyModelUtility.SURFACEMATERIALS = [material("NonWalk", false), material("Stone", true)];
  });
  afterAll(() => { OdysseyModelUtility.SURFACEMATERIALS = saved; });

  it("moves the vertices, face planes and edges", () => {
    const wok = makeWalkableGrid(3);
    const before = wok.vertices.map((v) => v.clone());
    const edgesBefore = [...wok.edges.values()].map((e) => e.line.start.clone());
    wok.translate(10, -4, 2);
    wok.vertices.forEach((v, i) => {
      expect(v.x).toBeCloseTo(before[i].x + 10);
      expect(v.y).toBeCloseTo(before[i].y - 4);
      expect(v.z).toBeCloseTo(before[i].z + 2);
    });
    // Each face's plane still passes through its corners.
    for(const face of wok.faces){
      const p = wok.vertices[face.a];
      expect(face.normal.dot(p) + face.coeff).toBeCloseTo(0);
    }
    [...wok.edges.values()].forEach((e, i) => {
      expect(e.line.start.x).toBeCloseTo(edgesBefore[i].x + 10);
      expect(e.line.start.y).toBeCloseTo(edgesBefore[i].y - 4);
    });
  });

  it("writes a file that reads back moved, with its edges' transitions", () => {
    const wok = makeWalkableGrid(2);
    const edge = [...wok.edges.values()][0];
    edge.transition = 3;
    const key = `${Math.min(edge.vertIdx1, edge.vertIdx2)}_${Math.max(edge.vertIdx1, edge.vertIdx2)}`;
    wok.translate(5, 6, 0);
    const read = new OdysseyWalkMesh(new BinaryReader(wok.toExportBuffer()));
    expect(read.faces).toHaveLength(wok.faces.length);
    const xs = read.vertices.map((v) => v.x), ys = read.vertices.map((v) => v.y);
    expect(Math.min(...xs)).toBeCloseTo(5);
    expect(Math.max(...xs)).toBeCloseTo(7);
    expect(Math.min(...ys)).toBeCloseTo(6);
    const back = [...read.edges.values()].find((e) => `${Math.min(e.vertIdx1, e.vertIdx2)}_${Math.max(e.vertIdx1, e.vertIdx2)}` === key);
    expect(back?.transition).toBe(3);
  });

  it("does nothing for a zero move", () => {
    const wok = makeWalkableGrid(1);
    const before = wok.vertices.map((v) => v.clone());
    wok.translate(0, 0, 0);
    expect(wok.vertices).toEqual(before);
  });
});
