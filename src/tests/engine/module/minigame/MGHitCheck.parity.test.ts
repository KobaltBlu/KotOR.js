/**
 * @jest-environment node
 *
 * hitCheckPart tests part nodes' MDL triangles directly (no scene raycaster),
 * from either side: hit/miss, distance and world normal must match a
 * double-sided raycast through the same transformed hierarchy, recorded from three.js.
 */
import { describe, expect, it } from "@jest/globals";
import { Vector3 } from "@math";
import { Group, Node } from "@gpu";
import { golden } from "../../../helpers/golden";
import { hitCheckPart } from "@engine/module/minigame/MGHitCheck";
import { OdysseyNodeGeometry } from "@engine/odyssey/OdysseyNodeGeometry";

const G = golden("MGHitCheck");

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Shape = { positions: number[]; indices: number[] };

/** Box (1 × 2 × 0.5) and sphere (r 0.4, 8 × 6) triangle data, recorded from three's generators. */
const shapes = G<any>() as { box: Shape; ball: Shape };

/** A part node carrying MDL geometry (node-local vertices + triangle indices). */
function mdlNode(shape: Shape): Node {
  const node = new Node();
  (node as any).geometry = new OdysseyNodeGeometry({ vertices: shape.positions, indices: shape.indices } as any);
  return node;
}

function makeGob(){
  const root = new Group();
  root.position.set(3, -2, 1);
  root.rotation.set(0.3, -0.2, 1.1);
  const part = new Group();
  part.position.set(0.5, 0, 0.25);
  part.rotation.z = 0.4;
  root.add(part);
  const box = mdlNode(shapes.box);
  box.position.set(0, 0.5, 0);
  box.scale.set(1.5, 1, 2);
  part.add(box);
  const ball = mdlNode(shapes.ball);
  ball.position.set(-1, 0, 0.5);
  part.add(ball);
  root.updateMatrixWorld(true);
  return { root, part };
}

describe("hitCheckPart on MDL node geometry", () => {
  it("agrees with a double-sided three raycast on 300 random segments", () => {
    const { root, part } = makeGob();
    const r = rng(13);
    let hits = 0;
    for(let i = 0; i < 300; i++){
      const from = [3 + (r() - 0.5) * 8, -2 + (r() - 0.5) * 8, 1 + (r() - 0.5) * 8];
      const to = [3 + (r() - 0.5) * 3, -2 + (r() - 0.5) * 3, 1 + (r() - 0.5) * 3];
      const expected = G<any>() as { distance: number; normal: number[] } | null;
      const out = { point: new Vector3(), normal: new Vector3() };
      const start = new Vector3(...from), end = new Vector3(...to);
      const got = hitCheckPart(root as any, part as any, start, end, out);
      expect(got).toBe(!!expected);
      if(expected){
        hits++;
        const p = start.clone().addScaledVector(end.clone().sub(start).normalize(), expected.distance);
        expect(out.point.distanceTo(p)).toBeLessThan(1e-6);
        expect(out.normal.x).toBeCloseTo(expected.normal[0], 6);
        expect(out.normal.y).toBeCloseTo(expected.normal[1], 6);
        expect(out.normal.z).toBeCloseTo(expected.normal[2], 6);
      }
    }
    expect(hits).toBeGreaterThan(20);
  });

  it("falls back to the part sphere when the part has no mesh", () => {
    const root = new Group();
    const part = new Node();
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
