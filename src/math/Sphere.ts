/**
 * Bounding sphere. API-compatible with three.js `Sphere`.
 *
 * Portions adapted from three.js (MIT License, Copyright 2010-2025 three.js authors).
 */
import { Box3 } from './Box3';
import { Vector3 } from './Vector3';
import type { Matrix4 } from './Matrix4';
import type { Plane } from './Plane';
import type { Vector3Like } from './types';

export class Sphere {
  readonly isSphere: true;

  center: Vector3;
  radius: number;

  constructor(center: Vector3 = new Vector3(), radius = -1) {
    this.isSphere = true;
    this.center = center;
    this.radius = radius;
  }

  set(center: Vector3Like, radius: number): this {
    this.center.copy(center);
    this.radius = radius;
    return this;
  }

  setFromPoints(points: ArrayLike<Vector3Like>, optionalCenter?: Vector3Like): this {
    const center = this.center;
    if (optionalCenter !== undefined) {
      center.copy(optionalCenter);
    } else {
      _box.setFromPoints(points).getCenter(center);
    }
    let maxRadiusSq = 0;
    for (let i = 0, il = points.length; i < il; i++) {
      maxRadiusSq = Math.max(maxRadiusSq, center.distanceToSquared(points[i]));
    }
    this.radius = Math.sqrt(maxRadiusSq);
    return this;
  }

  copy(sphere: { center: Vector3Like; radius: number }): this {
    this.center.copy(sphere.center);
    this.radius = sphere.radius;
    return this;
  }

  /** @deprecated Use isEmpty() instead. */
  empty(): boolean { return this.isEmpty(); }

  isEmpty(): boolean {
    return this.radius < 0;
  }

  makeEmpty(): this {
    this.center.set(0, 0, 0);
    this.radius = -1;
    return this;
  }

  containsPoint(point: Vector3Like): boolean {
    return this.center.distanceToSquared(point) <= this.radius * this.radius;
  }

  distanceToPoint(point: Vector3Like): number {
    return this.center.distanceTo(point) - this.radius;
  }

  intersectsSphere(sphere: { center: Vector3Like; radius: number }): boolean {
    const radiusSum = this.radius + sphere.radius;
    return this.center.distanceToSquared(sphere.center) <= radiusSum * radiusSum;
  }

  intersectsBox(box: Box3): boolean {
    return box.intersectsSphere(this);
  }

  intersectsPlane(plane: Plane | { distanceToPoint(p: Vector3Like): number }): boolean {
    return Math.abs(plane.distanceToPoint(this.center)) <= this.radius;
  }

  clampPoint(point: Vector3Like, target: Vector3): Vector3 {
    const deltaLengthSq = this.center.distanceToSquared(point);
    target.copy(point);
    if (deltaLengthSq > this.radius * this.radius) {
      target.sub(this.center).normalize();
      target.multiplyScalar(this.radius).add(this.center);
    }
    return target;
  }

  getBoundingBox(target: Box3): Box3 {
    if (this.isEmpty()) {
      target.makeEmpty();
      return target;
    }
    target.set(this.center, this.center);
    target.expandByScalar(this.radius);
    return target;
  }

  applyMatrix4(matrix: Matrix4): this {
    this.center.applyMatrix4(matrix);
    this.radius = this.radius * matrix.getMaxScaleOnAxis();
    return this;
  }

  translate(offset: Vector3Like): this {
    this.center.add(offset);
    return this;
  }

  expandByPoint(point: Vector3Like): this {
    if (this.isEmpty()) {
      this.center.copy(point);
      this.radius = 0;
      return this;
    }
    _v1.subVectors(point, this.center);
    const lengthSq = _v1.lengthSq();
    if (lengthSq > this.radius * this.radius) {
      const length = Math.sqrt(lengthSq);
      const delta = (length - this.radius) * 0.5;
      this.center.addScaledVector(_v1, delta / length);
      this.radius += delta;
    }
    return this;
  }

  union(sphere: Sphere): this {
    if (sphere.isEmpty()) {
      return this;
    }
    if (this.isEmpty()) {
      this.copy(sphere);
      return this;
    }
    if (this.center.equals(sphere.center) === true) {
      this.radius = Math.max(this.radius, sphere.radius);
    } else {
      _v2.subVectors(sphere.center, this.center).setLength(sphere.radius);
      this.expandByPoint(_v1.copy(sphere.center).add(_v2));
      this.expandByPoint(_v1.copy(sphere.center).sub(_v2));
    }
    return this;
  }

  equals(sphere: Sphere): boolean {
    return sphere.center.equals(this.center) && sphere.radius === this.radius;
  }

  clone(): this {
    return new (this.constructor as any)().copy(this);
  }

  toJSON(): { radius: number; center: number[] } {
    return {
      radius: this.radius,
      center: this.center.toArray(),
    };
  }

  fromJSON(json: { radius: number; center: ArrayLike<number> }): this {
    this.radius = json.radius;
    this.center.fromArray(json.center);
    return this;
  }
}

const _box = new Box3();
const _v1 = new Vector3();
const _v2 = new Vector3();
