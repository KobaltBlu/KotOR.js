/**
 * @jest-environment node
 *
 * The walkmesh raycasts without any renderer mesh: with no candidate faces it
 * walks the face AABB tree, which must agree with testing every face.
 */
import { describe, expect, it } from "@jest/globals";
import { Box3, Euler, Matrix4, Quaternion, Raycaster, Vector3 } from "@math";
import { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import { makeGridWalkmesh } from "../../helpers/gridWalkmesh";

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hilly = (x: number, y: number) => Math.sin(x * 0.7) * 0.8 + Math.cos(y * 0.5) * 0.6;

describe("OdysseyWalkMesh tree raycast", () => {
  it("builds an AABB tree for the synthetic walkmesh", () => {
    const wok = makeGridWalkmesh(8, 0, 0, hilly);
    expect(wok.aabbRoot).toBeDefined();
    expect(wok.faces).toHaveLength(128);
  });

  it("matches brute force over all faces (first hit, distance, face index)", () => {
    const wok = makeGridWalkmesh(8, 0, 0, hilly);
    const r = rng(7);
    const raycaster = new Raycaster();
    let hits = 0;
    for(let i = 0; i < 400; i++){
      const origin = new Vector3(-2 + r() * 12, -2 + r() * 12, 2 + r() * 6);
      const target = new Vector3(r() * 8, r() * 8, -1 + r() * 2);
      raycaster.set(origin, target.sub(origin).normalize());
      raycaster.near = 0;
      raycaster.far = Infinity;

      const tree = wok.raycast(raycaster);
      const brute = wok.raycastFaces(raycaster, wok.faces);
      expect(tree.length).toBe(brute.length);
      if(brute.length){
        hits++;
        expect(tree[0].distance).toBeCloseTo(brute[0].distance, 9);
        expect(tree[0].face).toBe(brute[0].face);
        expect(tree[0].faceIndex).toBe(wok.faces.indexOf(brute[0].face as any));
        expect(tree[0].object).toBe(wok);
      }
    }
    expect(hits).toBeGreaterThan(200);
  });

  it("walks the tree when given its own face list, not every face", () => {
    const wok = makeGridWalkmesh(8, 0, 0, hilly);
    const raycaster = new Raycaster(new Vector3(3.3, 4.1, 10), new Vector3(0, 0, -1));
    const brute = wok.raycastFaces(raycaster, wok.faces);
    let tested = 0;
    const counting = (wok as any).raycastFace;
    (wok as any).raycastFace = function(...args: any[]){ tested++; return counting.apply(this, args); };
    const viaList = wok.raycast(raycaster, wok.faces);
    expect(tested).toBeLessThan(wok.faces.length / 4);
    expect(viaList).toHaveLength(brute.length);
    expect(viaList[0].face).toBe(brute[0].face);
    expect(viaList[0].distance).toBeCloseTo(brute[0].distance, 9);
  });

  it("still tests only the faces given when they are a subset", () => {
    const wok = makeGridWalkmesh(4);
    const raycaster = new Raycaster(new Vector3(0.5, 0.25, 1), new Vector3(0, 0, -1));
    const hit = wok.raycast(raycaster)[0];
    const others = wok.faces.filter((f) => f !== hit.face);
    expect(wok.raycast(raycaster, others)).toHaveLength(0);
    expect(wok.raycast(raycaster, [hit.face as any])).toHaveLength(1);
  });

  it("gives the nearest hit's distance, wherever the walkmesh was moved to", () => {
    const wok = makeGridWalkmesh(8, 0, 0, hilly);
    const some = wok.faces.filter((_, i) => i % 3 !== 0);
    const r = rng(11);
    const raycaster = new Raycaster();
    let hits = 0;
    for(let i = 0; i < 300; i++){
      if(i % 50 === 0) wok.matrixWorld = new Matrix4().makeRotationZ(i * 0.01).setPosition(i * 0.02, 0, 0);
      const origin = new Vector3(-2 + r() * 12, -2 + r() * 12, 2 + r() * 6);
      raycaster.set(origin, new Vector3(r() * 8, r() * 8, -1 + r() * 2).sub(origin).normalize());
      raycaster.far = i % 2 ? 6 : Infinity;
      for(const faces of [some, wok.faces]){
        const all = wok.raycast(raycaster, faces);
        if(all.length) hits++;
        expect(wok.nearestHitDistance(raycaster, faces)).toBe(all.length ? all[0].distance : Infinity);
      }
    }
    expect(hits).toBeGreaterThan(100);
  });

  it("hits only faces the filter accepts, through the tree or without one", () => {
    const wok = makeGridWalkmesh(4);
    const raycaster = new Raycaster(new Vector3(0.5, 0.25, 1), new Vector3(0, 0, -1));
    const hit = wok.raycast(raycaster)[0];
    const reject = (face: any) => face !== hit.face;
    expect(wok.raycast(raycaster, wok.faces, reject)).toHaveLength(0);
    expect(wok.raycast(raycaster, undefined, () => true)).toHaveLength(1);
    wok.aabbRoot = undefined;
    expect(wok.raycast(raycaster, wok.faces, reject)).toHaveLength(0);
    expect(wok.raycast(raycaster, wok.faces, () => true)).toHaveLength(1);
  });

  it("applies matrixWorld and the near/far range", () => {
    const wok = makeGridWalkmesh(4);
    wok.matrixWorld.compose(
      new Vector3(100, 50, 3),
      new Quaternion().setFromEuler(new Euler(0, 0, Math.PI / 2)),
      new Vector3(1, 1, 1),
    );
    // Local (1,1) maps to world (100-1, 50+1) under the 90° yaw.
    const raycaster = new Raycaster(new Vector3(99, 51, 10), new Vector3(0, 0, -1), 0, 20);
    const hits = wok.raycast(raycaster);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0].point.z).toBeCloseTo(3, 9);
    expect(hits[0].distance).toBeCloseTo(7, 9);

    raycaster.far = 5;
    expect(wok.raycast(raycaster)).toHaveLength(0);
  });

  it("falls back to every face when there is no tree", () => {
    const wok = makeGridWalkmesh(2);
    wok.aabbRoot = undefined;
    const raycaster = new Raycaster(new Vector3(0.5, 0.25, 1), new Vector3(0, 0, -1));
    const hits = wok.raycast(raycaster);
    expect(hits).toHaveLength(1);
    expect(hits[0].object).toBe(wok);
  });

  it("box is the local bounds of the face vertices", () => {
    const wok = makeGridWalkmesh(3, 5, -2, (x) => x * 0.1);
    const expected = new Box3().setFromPoints(wok.vertices);
    expect(wok.box.min.toArray()).toEqual(expected.min.toArray());
    expect(wok.box.max.toArray()).toEqual(expected.max.toArray());
    // World placement does not change the local box.
    wok.matrixWorld.copy(new Matrix4().makeTranslation(10, 0, 0));
    wok.computeLocalBox();
    expect(wok.box.min.toArray()).toEqual(expected.min.toArray());
  });

  it("bumps renderRevision on edits and notifies dispose listeners", () => {
    const wok = makeGridWalkmesh(2);
    const before = wok.renderRevision;
    wok.setFaceWalkIndex(0, 1);
    expect(wok.renderRevision).toBeGreaterThan(before);

    const seen: OdysseyWalkMesh[] = [];
    const listener = (w: OdysseyWalkMesh) => seen.push(w);
    OdysseyWalkMesh.disposeListeners.add(listener);
    try{
      wok.dispose();
    }finally{
      OdysseyWalkMesh.disposeListeners.delete(listener);
    }
    expect(seen).toEqual([wok]);
  });
});
