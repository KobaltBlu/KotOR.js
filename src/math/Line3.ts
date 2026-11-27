/**
 * Line segment between two points. API-compatible with three.js `Line3`.
 *
 * Portions adapted from three.js (MIT License, Copyright 2010-2025 three.js authors).
 */
import { Vector3 } from './Vector3';
import { clamp } from './MathUtils';
import type { Matrix4 } from './Matrix4';
import type { Vector3Like } from './types';

export class Line3 {
  start: Vector3;
  end: Vector3;

  constructor(start: Vector3 = new Vector3(), end: Vector3 = new Vector3()) {
    this.start = start;
    this.end = end;
  }

  set(start: Vector3Like, end: Vector3Like): this {
    this.start.copy(start);
    this.end.copy(end);
    return this;
  }

  copy(line: { start: Vector3Like; end: Vector3Like }): this {
    this.start.copy(line.start);
    this.end.copy(line.end);
    return this;
  }

  getCenter(target: Vector3): Vector3 {
    return target.addVectors(this.start, this.end).multiplyScalar(0.5);
  }

  delta(target: Vector3): Vector3 {
    return target.subVectors(this.end, this.start);
  }

  distanceSq(): number {
    return this.start.distanceToSquared(this.end);
  }

  distance(): number {
    return this.start.distanceTo(this.end);
  }

  at(t: number, target: Vector3): Vector3 {
    return this.delta(target).multiplyScalar(t).add(this.start);
  }

  closestPointToPointParameter(point: Vector3Like, clampToLine: boolean): number {
    _startP.subVectors(point, this.start);
    _startEnd.subVectors(this.end, this.start);
    const startEnd2 = _startEnd.dot(_startEnd);
    if (startEnd2 === 0) return 0;
    const startEnd_startP = _startEnd.dot(_startP);
    let t = startEnd_startP / startEnd2;
    if (clampToLine) {
      t = clamp(t, 0, 1);
    }
    return t;
  }

  closestPointToPoint(point: Vector3Like, clampToLine: boolean, target: Vector3): Vector3 {
    const t = this.closestPointToPointParameter(point, clampToLine);
    return this.delta(target).multiplyScalar(t).add(this.start);
  }

  distanceSqToLine3(line: Line3, c1: Vector3 = _c1, c2: Vector3 = _c2): number {
    const EPSILON = 1e-8 * 1e-8;
    let s: number, t: number;
    const p1 = this.start;
    const p2 = line.start;
    const q1 = this.end;
    const q2 = line.end;

    _d1.subVectors(q1, p1);
    _d2.subVectors(q2, p2);
    _r.subVectors(p1, p2);

    const a = _d1.dot(_d1);
    const e = _d2.dot(_d2);
    const f = _d2.dot(_r);

    if (a <= EPSILON && e <= EPSILON) {
      c1.copy(p1);
      c2.copy(p2);
      c1.sub(c2);
      return c1.dot(c1);
    }

    if (a <= EPSILON) {
      s = 0;
      t = f / e;
      t = clamp(t, 0, 1);
    } else {
      const c = _d1.dot(_r);
      if (e <= EPSILON) {
        t = 0;
        s = clamp(-c / a, 0, 1);
      } else {
        const b = _d1.dot(_d2);
        const denom = a * e - b * b;
        if (denom !== 0) {
          s = clamp((b * f - c * e) / denom, 0, 1);
        } else {
          s = 0;
        }
        t = (b * s + f) / e;
        if (t < 0) {
          t = 0;
          s = clamp(-c / a, 0, 1);
        } else if (t > 1) {
          t = 1;
          s = clamp((b - c) / a, 0, 1);
        }
      }
    }

    c1.copy(p1).addScaledVector(_d1, s);
    c2.copy(p2).addScaledVector(_d2, t);
    return c1.distanceToSquared(c2);
  }

  applyMatrix4(matrix: Matrix4 | { elements: ArrayLike<number> }): this {
    this.start.applyMatrix4(matrix);
    this.end.applyMatrix4(matrix);
    return this;
  }

  equals(line: Line3): boolean {
    return line.start.equals(this.start) && line.end.equals(this.end);
  }

  clone(): this {
    return new (this.constructor as any)().copy(this);
  }
}

const _startP = new Vector3();
const _startEnd = new Vector3();
const _d1 = new Vector3();
const _d2 = new Vector3();
const _r = new Vector3();
const _c1 = new Vector3();
const _c2 = new Vector3();
