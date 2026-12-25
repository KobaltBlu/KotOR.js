import { describe, expect, it } from '@jest/globals';
import { Vector3 } from '@math';
import { WindManager } from '@engine/managers/WindManager';

/** The turned wind worked out with vectors and trigonometry, step by step. */
function turned(v: Vector3, horizontal: number, vertical: number): Vector3 {
  const step = Math.PI / 16;
  const h = Math.round(horizontal / step) & 31, w = Math.round(vertical / step) & 31;
  const hc = Math.cos(h * step), hs = Math.sin(h * step), vc = Math.cos(w * step), vs = Math.sin(w * step);
  const qw = vc * hc, u = new Vector3(vc * hs, vs * hc, -vs * hs);
  const result = new Vector3().copy(u).multiplyScalar(2 * u.dot(v));
  result.addScaledVector(v, qw * qw - u.dot(u));
  return result.add(new Vector3().crossVectors(u, v).multiplyScalar(2 * qw));
}

describe('WindManager', () => {
  it('turns the wind exactly as the vector formula does', () => {
    const wind = new WindManager() as unknown as { rotateVectorByTrigLookup(v: Vector3, h: number, w: number): Vector3 };
    for (let i = 0; i < 4000; i++) {
      const v = new Vector3(Math.random() * 4 - 2, Math.random() * 4 - 2, Math.random() * 4 - 2);
      const h = Math.random() * 14 - 7, w = Math.random() * 14 - 7;
      expect(wind.rotateVectorByTrigLookup(v, h, w).toArray()).toEqual(turned(v, h, w).toArray());
    }
  });

  it('adds gusts to the global wind without changing the place asked about', () => {
    const wind = new WindManager();
    wind.applyWindLevel(1);
    const place = new Vector3(3, 4, 0);
    const calm = wind.getGlobalWind(place, 1).clone();
    wind.addPointSourceWind(new Vector3(2, 4, 0), 5, 3, 2);
    expect(wind.getGlobalWind(place, 1).distanceTo(calm)).toBeGreaterThan(0.1);
    expect(place.toArray()).toEqual([3, 4, 0]);
  });
});
