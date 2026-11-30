import { Vector3 } from './Vector3';

/** A quadratic Bézier from v0 to v2 pulled toward v1 (three.js `QuadraticBezierCurve3`'s `getPoint`). */
export class QuadraticBezierCurve3 {
  readonly isQuadraticBezierCurve3 = true;

  constructor(
    public v0: Vector3 = new Vector3(),
    public v1: Vector3 = new Vector3(),
    public v2: Vector3 = new Vector3(),
  ) {}

  /** The point at `t` in [0, 1]. */
  getPoint(t: number, out: Vector3 = new Vector3()): Vector3 {
    const k = 1 - t;
    const a = k * k, b = 2 * k * t, c = t * t;
    const { v0, v1, v2 } = this;
    return out.set(a * v0.x + b * v1.x + c * v2.x, a * v0.y + b * v1.y + c * v2.y, a * v0.z + b * v1.z + c * v2.z);
  }
}
