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
import { makeGridWalkmesh as makeGrid } from "../../helpers/gridWalkmesh";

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

describe("OdysseyWalkMesh.turnAboutZ", () => {
  let saved: SurfaceMaterial[];
  beforeAll(() => {
    saved = OdysseyModelUtility.SURFACEMATERIALS;
    OdysseyModelUtility.SURFACEMATERIALS = [material("NonWalk", false), material("Stone", true)];
  });
  afterAll(() => { OdysseyModelUtility.SURFACEMATERIALS = saved; });

  it("turns the vertices about the pivot and keeps the face planes through their corners", () => {
    const wok = makeWalkableGrid(3);
    const before = wok.vertices.map((v) => v.clone());
    wok.turnAboutZ(1, 10, 20);
    wok.vertices.forEach((v, i) => {
      // A quarter turn counter-clockwise: (x, y) about the pivot goes to (-y, x).
      expect(v.x).toBeCloseTo(10 - (before[i].y - 20));
      expect(v.y).toBeCloseTo(20 + (before[i].x - 10));
      expect(v.z).toBeCloseTo(before[i].z);
    });
    for(const face of wok.faces){
      for(const corner of [face.a, face.b, face.c]){
        expect(face.normal.dot(wok.vertices[corner]) + face.coeff).toBeCloseTo(0);
      }
    }
    for(const edge of wok.edges.values()){
      expect(edge.line.start.equals(wok.vertices[edge.vertIdx1])).toBe(true);
    }
  });

  it("comes back where it started after four turns, and minus one is three", () => {
    const a = makeWalkableGrid(2), b = makeWalkableGrid(2);
    const before = a.vertices.map((v) => v.clone());
    for(let i = 0; i < 4; i++) a.turnAboutZ(1, 3, -2);
    a.vertices.forEach((v, i) => {
      expect(v.x).toBeCloseTo(before[i].x);
      expect(v.y).toBeCloseTo(before[i].y);
    });
    a.turnAboutZ(-1, 1, 1);
    b.turnAboutZ(3, 1, 1);
    a.vertices.forEach((v, i) => {
      expect(v.x).toBeCloseTo(b.vertices[i].x);
      expect(v.y).toBeCloseTo(b.vertices[i].y);
    });
  });

  it("writes a file that reads back turned, with its edges' transitions", () => {
    const wok = makeWalkableGrid(2);
    const edge = [...wok.edges.values()][0];
    edge.transition = 2;
    const key = `${Math.min(edge.vertIdx1, edge.vertIdx2)}_${Math.max(edge.vertIdx1, edge.vertIdx2)}`;
    wok.turnAboutZ(2, 0, 0);
    const read = new OdysseyWalkMesh(new BinaryReader(wok.toExportBuffer()));
    const xs = read.vertices.map((v) => v.x), ys = read.vertices.map((v) => v.y);
    expect(Math.min(...xs)).toBeCloseTo(-2);
    expect(Math.max(...xs)).toBeCloseTo(0);
    expect(Math.min(...ys)).toBeCloseTo(-2);
    const back = [...read.edges.values()].find((e) => `${Math.min(e.vertIdx1, e.vertIdx2)}_${Math.max(e.vertIdx1, e.vertIdx2)}` === key);
    expect(back?.transition).toBe(2);
  });
});
