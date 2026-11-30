/**
 * Infinite plane in Hessian normal form. API-compatible with three.js `Plane`.
 *
 * Portions adapted from three.js (MIT License, Copyright 2010-2025 three.js authors).
 */
import { Matrix3 } from './Matrix3';
import { Vector3 } from './Vector3';
import type { Box3 } from './Box3';
import type { Line3 } from './Line3';
import type { Matrix4 } from './Matrix4';
import type { Sphere } from './Sphere';
import type { Vector3Like } from './types';

export class Plane {
  readonly isPlane: true;

  normal: Vector3;
  constant: number;

  constructor(normal: Vector3 = new Vector3(1, 0, 0), constant = 0) {
    this.isPlane = true;
    this.normal = normal;
    this.constant = constant;
  }

  set(normal: Vector3Like, constant: number): this {
    this.normal.copy(normal);
    this.constant = constant;
    return this;
  }

  setComponents(x: number, y: number, z: number, w: number): this {
    this.normal.set(x, y, z);
    this.constant = w;
    return this;
  }

  setFromNormalAndCoplanarPoint(normal: Vector3Like, point: Vector3Like): this {
    this.normal.copy(normal);
    this.constant = -(point.x * this.normal.x + point.y * this.normal.y + point.z * this.normal.z);
    return this;
  }

  setFromCoplanarPoints(a: Vector3Like, b: Vector3Like, c: Vector3Like): this {
    const normal = _vector1.subVectors(c, b).cross(_vector2.subVectors(a, b)).normalize();
    this.setFromNormalAndCoplanarPoint(normal, a);
    return this;
  }

  copy(plane: { normal: Vector3Like; constant: number }): this {
    this.normal.copy(plane.normal);
    this.constant = plane.constant;
    return this;
  }

  normalize(): this {
    const inverseNormalLength = 1.0 / this.normal.length();
    this.normal.multiplyScalar(inverseNormalLength);
    this.constant *= inverseNormalLength;
    return this;
  }

  negate(): this {
    this.constant *= -1;
    this.normal.negate();
    return this;
  }

  distanceToPoint(point: Vector3Like): number {
    return this.normal.dot(point) + this.constant;
  }

  distanceToSphere(sphere: { center: Vector3Like; radius: number }): number {
    return this.distanceToPoint(sphere.center) - sphere.radius;
  }

  projectPoint(point: Vector3Like, target: Vector3): Vector3 {
    return target.copy(point).addScaledVector(this.normal, -this.distanceToPoint(point));
  }

  intersectLine(line: Line3, target: Vector3, clampToLine = true): Vector3 | null {
    const direction = line.delta(_vector1);
    const denominator = this.normal.dot(direction);

    if (denominator === 0) {
      if (this.distanceToPoint(line.start) === 0) {
        return target.copy(line.start);
      }
      return null;
    }

    const t = -(line.start.dot(this.normal) + this.constant) / denominator;
    if (clampToLine === true && (t < 0 || t > 1)) {
      return null;
    }
    return target.copy(line.start).addScaledVector(direction, t);
  }

  /** @deprecated Use intersectsLine() instead. */
  isIntersectionLine(l: { start: Vector3Like; end: Vector3Like }): boolean { return this.intersectsLine(l); }

  intersectsLine(line: { start: Vector3Like; end: Vector3Like }): boolean {
    const startSign = this.distanceToPoint(line.start);
    const endSign = this.distanceToPoint(line.end);
    return (startSign < 0 && endSign > 0) || (endSign < 0 && startSign > 0);
  }

  intersectsBox(box: Box3): boolean {
    return box.intersectsPlane(this);
  }

  intersectsSphere(sphere: Sphere): boolean {
    return sphere.intersectsPlane(this);
  }

  coplanarPoint(target: Vector3): Vector3 {
    return target.copy(this.normal).multiplyScalar(-this.constant);
  }

  applyMatrix4(matrix: Matrix4, optionalNormalMatrix?: Matrix3): this {
    const normalMatrix = optionalNormalMatrix || _normalMatrix.getNormalMatrix(matrix);
    const referencePoint = this.coplanarPoint(_vector1).applyMatrix4(matrix);
    const normal = this.normal.applyMatrix3(normalMatrix).normalize();
    this.constant = -referencePoint.dot(normal);
    return this;
  }

  translate(offset: Vector3Like): this {
    this.constant -= offset.x * this.normal.x + offset.y * this.normal.y + offset.z * this.normal.z;
    return this;
  }

  equals(plane: Plane): boolean {
    return plane.normal.equals(this.normal) && plane.constant === this.constant;
  }

  clone(): this {
    return new (this.constructor as any)().copy(this);
  }

  toJSON(): { normal: number[]; constant: number } {
    return {
      normal: this.normal.toArray(),
      constant: this.constant,
    };
  }

  fromJSON(json: { normal: ArrayLike<number>; constant: number }): this {
    this.normal.fromArray(json.normal);
    this.constant = json.constant;
    return this;
  }
}

const _vector1 = new Vector3();
const _vector2 = new Vector3();
const _normalMatrix = new Matrix3();
