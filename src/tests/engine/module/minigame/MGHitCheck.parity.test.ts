/**
 * @jest-environment node
 *
 * hitCheckPart tests part nodes' MDL triangles directly (no scene raycaster),
 * from either side: hit/miss, distance and world normal must match a
 * double-sided raycast through the same transformed hierarchy.
 */
import { describe, expect, it } from "@jest/globals";
import * as THREE from "three";
import { Vector3 } from "@math";
import { hitCheckPart } from "@engine/module/minigame/MGHitCheck";
import { OdysseyNodeGeometry } from "@engine/odyssey/OdysseyNodeGeometry";

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A part node carrying MDL geometry (node-local vertices + triangle indices) from a three shape. */
function mdlNode(shape: THREE.BufferGeometry): THREE.Object3D {
  const node = new THREE.Object3D();
  const positions = Array.from(shape.getAttribute("position").array as Float32Array);
  const indices = Array.from(shape.index!.array as ArrayLike<number>);
  (node as any).geometry = new OdysseyNodeGeometry({ vertices: positions, indices } as any);
  return node;
}

function makeGob(){
  const root = new THREE.Group();
  root.position.set(3, -2, 1);
  root.rotation.set(0.3, -0.2, 1.1);
  const part = new THREE.Group();
  part.position.set(0.5, 0, 0.25);
  part.rotation.z = 0.4;
  root.add(part);
  const boxShape = new THREE.BoxGeometry(1, 2, 0.5), ballShape = new THREE.SphereGeometry(0.4, 8, 6);
  const box = mdlNode(boxShape);
  box.position.set(0, 0.5, 0);
  box.scale.set(1.5, 1, 2);
  part.add(box);
  const ball = mdlNode(ballShape);
  ball.position.set(-1, 0, 0.5);
  part.add(ball);
  // Reference: the same shapes as double-sided three meshes.
  const reference = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  for(const [node, shape] of [[box, boxShape], [ball, ballShape]] as const){
    const mesh = new THREE.Mesh(shape, material);
    mesh.matrixAutoUpdate = false;
    reference.add(mesh);
    (mesh as any).source = node;
  }
  root.updateMatrixWorld(true);
  for(const mesh of reference.children){ mesh.matrix.copy((mesh as any).source.matrixWorld); }
  reference.updateMatrixWorld(true);
  return { root, part, reference };
}

function threeHit(reference: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3){
  const dir = to.clone().sub(from);
  const len = dir.length();
  const raycaster = new THREE.Raycaster(from, dir.normalize(), 0, len);
  const hits = raycaster.intersectObjects(reference.children, true).filter((h) => h.distance <= len);
  if(!hits.length) return undefined;
  const best = hits[0];
  const normal = best.face!.normal.clone().transformDirection(best.object.matrixWorld).normalize();
  return { distance: best.distance, normal };
}

describe("hitCheckPart on MDL node geometry", () => {
  it("agrees with a double-sided three raycast on 300 random segments", () => {
    const { root, part, reference } = makeGob();
    const r = rng(13);
    let hits = 0;
    for(let i = 0; i < 300; i++){
      const from = new THREE.Vector3(3 + (r() - 0.5) * 8, -2 + (r() - 0.5) * 8, 1 + (r() - 0.5) * 8);
      const to = new THREE.Vector3(3 + (r() - 0.5) * 3, -2 + (r() - 0.5) * 3, 1 + (r() - 0.5) * 3);
      const expected = threeHit(reference, from, to);
      const out = { point: new Vector3(), normal: new Vector3() };
      const got = hitCheckPart(root as any, part as any, new Vector3(from.x, from.y, from.z), new Vector3(to.x, to.y, to.z), out);
      expect(got).toBe(!!expected);
      if(expected){
        hits++;
        const dir = to.clone().sub(from).normalize();
        const p = from.clone().addScaledVector(dir, expected.distance);
        expect(out.point.distanceTo(new Vector3(p.x, p.y, p.z))).toBeLessThan(1e-6);
        expect(out.normal.x).toBeCloseTo(expected.normal.x, 6);
        expect(out.normal.y).toBeCloseTo(expected.normal.y, 6);
        expect(out.normal.z).toBeCloseTo(expected.normal.z, 6);
      }
    }
    expect(hits).toBeGreaterThan(20);
  });

  it("falls back to the part sphere when the part has no mesh", () => {
    const root = new THREE.Group();
    const part = new THREE.Object3D();
    part.position.set(5, 0, 0);
    part.userData.sphereRadius = 1;
    root.add(part);
    root.updateMatrixWorld(true);
    const out = { point: new Vector3(), normal: new Vector3() };
    expect(hitCheckPart(root as any, part as any, new Vector3(0, 0, 0), new Vector3(10, 0, 0), out)).toBe(true);
    expect(out.point.toArray()).toEqual([5, 0, 0]);
    expect(hitCheckPart(root as any, part as any, new Vector3(0, 3, 0), new Vector3(10, 3, 0))).toBe(false);
  });
});
