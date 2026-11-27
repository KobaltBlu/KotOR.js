/**
 * @jest-environment node
 *
 * @math CatmullRomCurve3 matches three's for path smoothing (ComputedPath).
 */
import { describe, expect, it } from "@jest/globals";
import * as THREE from "three";
import { CatmullRomCurve3, Vector3, type CatmullRomCurveType } from "@math";

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("CatmullRomCurve3 parity", () => {
  for(const curveType of ['centripetal', 'chordal', 'catmullrom'] as CatmullRomCurveType[]){
    for(const closed of [false, true]){
      it(`${curveType}${closed ? ' closed' : ''}: getPoints matches three`, () => {
        const r = rng(curveType.length * 31 + (closed ? 1 : 0));
        const raw = Array.from({ length: 7 }, () => [r() * 20 - 10, r() * 20 - 10, r() * 3]);
        // Include a repeated point to exercise the dt safety checks.
        raw.splice(3, 0, raw[2].slice());
        const ours = new CatmullRomCurve3(raw.map(([x, y, z]) => new Vector3(x, y, z)), closed, curveType, 0.3);
        const theirs = new THREE.CatmullRomCurve3(raw.map(([x, y, z]) => new THREE.Vector3(x, y, z)), closed, curveType, 0.3);
        const a = ours.getPoints(37);
        const b = theirs.getPoints(37);
        expect(a).toHaveLength(b.length);
        for(let i = 0; i < a.length; i++){
          expect(a[i].x).toBeCloseTo(b[i].x, 12);
          expect(a[i].y).toBeCloseTo(b[i].y, 12);
          expect(a[i].z).toBeCloseTo(b[i].z, 12);
        }
      });
    }
  }
});
