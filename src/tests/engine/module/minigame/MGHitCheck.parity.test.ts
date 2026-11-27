/**
 * @jest-environment node
 *
 * hitCheckPart tests part triangles directly (no scene raycaster). It must
 * agree with three's mesh raycast on the same geometry: hit/miss, distance
 * and world normal, across material sides and transformed hierarchies.
 */
import { describe, expect, it } from "@jest/globals";
import * as THREE from "three";
import { Vector3 } from "@math";
import { hitCheckPart } from "@engine/module/minigame/MGHitCheck";

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeGob(side: THREE.Side){
  const root = new THREE.Group();
  root.position.set(3, -2, 1);
  root.rotation.set(0.3, -0.2, 1.1);
  const part = new THREE.Group();
  part.position.set(0.5, 0, 0.25);
  part.rotation.z = 0.4;
  root.add(part);
  const box = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.5), new THREE.MeshBasicMaterial({ side }));
  box.position.set(0, 0.5, 0);
  box.scale.set(1.5, 1, 2);
  part.add(box);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.4, 8, 6), new THREE.MeshBasicMaterial({ side }));
  ball.position.set(-1, 0, 0.5);
  part.add(ball);
  root.updateMatrixWorld(true);
  return { root, part };
}

function threeHit(part: THREE.Object3D, from: THREE.Vector3, to: THREE.Vector3){
  const dir = to.clone().sub(from);
  const len = dir.length();
  const raycaster = new THREE.Raycaster(from, dir.normalize(), 0, len);
  const meshes: THREE.Mesh[] = [];
  part.traverse((o) => { if((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  const hits = raycaster.intersectObjects(meshes, true).filter((h) => h.distance <= len);
  if(!hits.length) return undefined;
  const best = hits[0];
  const normal = best.face!.normal.clone().transformDirection(best.object.matrixWorld).normalize();
  return { distance: best.distance, normal };
}

describe("hitCheckPart parity with three raycast", () => {
  for(const [label, side] of [["FrontSide", THREE.FrontSide], ["BackSide", THREE.BackSide], ["DoubleSide", THREE.DoubleSide]] as const){
    it(`agrees on 300 random segments (${label})`, () => {
      const { root, part } = makeGob(side);
      const r = rng(side + 11);
      let hits = 0;
      for(let i = 0; i < 300; i++){
        const from = new THREE.Vector3(3 + (r() - 0.5) * 8, -2 + (r() - 0.5) * 8, 1 + (r() - 0.5) * 8);
        const to = new THREE.Vector3(3 + (r() - 0.5) * 3, -2 + (r() - 0.5) * 3, 1 + (r() - 0.5) * 3);
        const expected = threeHit(part, from, to);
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
  }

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
