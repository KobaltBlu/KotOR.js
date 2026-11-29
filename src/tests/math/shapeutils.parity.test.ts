import { describe, expect, it } from '@jest/globals';
import * as THREE from 'three';
import { ShapeUtils } from '@math';

function area2(points: { x: number; y: number }[], tris: number[][]): number {
  let a = 0;
  for (const [i, j, k] of tris) {
    const p = points[i], q = points[j], r = points[k];
    a += (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  }
  return a / 2;
}

const shapes: Record<string, [number, number][]> = {
  square: [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]],
  clockwise: [[-0.5, 0.5], [0.5, 0.5], [0.5, -0.5], [-0.5, -0.5]],
  concave: [[0, 0], [4, 0], [4, 4], [2, 1], [0, 4]],
  lshape: [[0, 0], [3, 0], [3, 1], [1, 1], [1, 3], [0, 3]],
  collinear: [[0, 0], [1, 0], [2, 0], [2, 2], [0, 2]],
  triangle: [[0, 0], [1, 0], [0, 1]],
};

describe('ShapeUtils.triangulateShape', () => {
  for (const [name, coords] of Object.entries(shapes)) {
    it(`covers the ${name} polygon with the same area and winding as three`, () => {
      const ours = coords.map(([x, y]) => ({ x, y }));
      const theirs = coords.map(([x, y]) => new THREE.Vector2(x, y));
      const a = ShapeUtils.triangulateShape(ours, []);
      const b = THREE.ShapeUtils.triangulateShape(theirs, []);
      expect(a.length).toBe(b.length);
      expect(area2(ours, a)).toBeCloseTo(area2(ours, b), 9);
      expect(area2(ours, a)).toBeCloseTo(Math.abs(ShapeUtils.area(ours)), 9);
      for (const tri of a) expect(new Set(tri).size).toBe(3);
    });
  }

  it('returns nothing for fewer than three points', () => {
    expect(ShapeUtils.triangulateShape([{ x: 0, y: 0 }, { x: 1, y: 0 }])).toEqual([]);
  });

  it('matches three area and winding helpers', () => {
    const pts = shapes.concave.map(([x, y]) => ({ x, y }));
    expect(ShapeUtils.area(pts)).toBeCloseTo(THREE.ShapeUtils.area(pts.map((p) => new THREE.Vector2(p.x, p.y))), 9);
    expect(ShapeUtils.isClockWise(shapes.clockwise.map(([x, y]) => ({ x, y })))).toBe(true);
  });
});
