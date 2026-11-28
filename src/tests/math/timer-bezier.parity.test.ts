import { describe, expect, it } from '@jest/globals';
import * as THREE from 'three';
import { QuadraticBezierCurve3, Timer, Vector3 } from '@math';

describe('Timer', () => {
  it('reports scaled deltas and elapsed time in seconds like three', () => {
    const ours = new Timer(), theirs = new THREE.Timer();
    // The first step runs from each timer's own construction time.
    ours.update(900); theirs.update(900);
    let elapsedOurs = 0, elapsedTheirs = 0;
    for (const [stamp, scale] of [[1000, 1], [1016, 1], [1050, 2], [1100, 0.5]] as const) {
      ours.setTimescale(scale); theirs.setTimescale(scale);
      ours.update(stamp); theirs.update(stamp);
      expect(ours.getDelta()).toBeCloseTo(theirs.getDelta(), 9);
      elapsedOurs += ours.getDelta(); elapsedTheirs += theirs.getDelta();
      expect(elapsedOurs).toBeCloseTo(elapsedTheirs, 9);
    }
  });
});

describe('QuadraticBezierCurve3', () => {
  it('matches three at every sample', () => {
    const a = [1, 2, 3], b = [4, -1, 0.5], c = [-2, 6, 9];
    const ours = new QuadraticBezierCurve3(new Vector3(...a), new Vector3(...b), new Vector3(...c));
    const theirs = new THREE.QuadraticBezierCurve3(new THREE.Vector3(...a), new THREE.Vector3(...b), new THREE.Vector3(...c));
    for (const t of [0, 0.25, 0.5, 0.8, 1]) {
      const p = ours.getPoint(t), q = theirs.getPoint(t);
      expect(p.x).toBeCloseTo(q.x, 9); expect(p.y).toBeCloseTo(q.y, 9); expect(p.z).toBeCloseTo(q.z, 9);
    }
  });
});
