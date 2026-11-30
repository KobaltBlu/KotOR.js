/**
 * Axis-aligned bounding box in 2D. API-compatible with three.js `Box2`.
 *
 * Portions adapted from three.js (MIT License, Copyright 2010-2025 three.js authors).
 */
import { Vector2 } from './Vector2';
import type { Vector2Like } from './types';

export class Box2 {

  min: Vector2;
  max: Vector2;

  constructor(
    min: Vector2 = new Vector2(+Infinity, +Infinity),
    max: Vector2 = new Vector2(-Infinity, -Infinity),
  ) {
    (this as any).isBox2 = true;
    this.min = min;
    this.max = max;
  }

  set(min: Vector2Like, max: Vector2Like): this {
    this.min.copy(min);
    this.max.copy(max);
    return this;
  }

  setFromPoints(points: ArrayLike<Vector2Like>): this {
    this.makeEmpty();
    for (let i = 0, il = points.length; i < il; i++) {
      this.expandByPoint(points[i]);
    }
    return this;
  }

  setFromCenterAndSize(center: Vector2Like, size: Vector2Like): this {
    const halfSize = _vector.copy(size).multiplyScalar(0.5);
    this.min.copy(center).sub(halfSize);
    this.max.copy(center).add(halfSize);
    return this;
  }

  clone(): this {
    return new (this.constructor as any)().copy(this);
  }

  copy(box: { min: Vector2Like; max: Vector2Like }): this {
    this.min.copy(box.min);
    this.max.copy(box.max);
    return this;
  }

  makeEmpty(): this {
    this.min.x = this.min.y = +Infinity;
    this.max.x = this.max.y = -Infinity;
    return this;
  }

  /** @deprecated Use isEmpty() instead. */
  empty(): boolean { return this.isEmpty(); }

  /** @deprecated Use intersectsBox() instead. */
  isIntersectionBox(b: { min: Vector2Like; max: Vector2Like }): boolean { return this.intersectsBox(b); }

  isEmpty(): boolean {
    return this.max.x < this.min.x || this.max.y < this.min.y;
  }

  getCenter(target: Vector2): Vector2 {
    return this.isEmpty() ? target.set(0, 0) : target.addVectors(this.min, this.max).multiplyScalar(0.5);
  }

  getSize(target: Vector2): Vector2 {
    return this.isEmpty() ? target.set(0, 0) : target.subVectors(this.max, this.min);
  }

  expandByPoint(point: Vector2Like): this {
    this.min.min(point);
    this.max.max(point);
    return this;
  }

  expandByVector(vector: Vector2Like): this {
    this.min.sub(vector);
    this.max.add(vector);
    return this;
  }

  expandByScalar(scalar: number): this {
    this.min.addScalar(-scalar);
    this.max.addScalar(scalar);
    return this;
  }

  containsPoint(point: Vector2Like): boolean {
    return point.x >= this.min.x && point.x <= this.max.x
      && point.y >= this.min.y && point.y <= this.max.y;
  }

  containsBox(box: Box2): boolean {
    return this.min.x <= box.min.x && box.max.x <= this.max.x
      && this.min.y <= box.min.y && box.max.y <= this.max.y;
  }

  getParameter(point: Vector2Like, target: Vector2): Vector2 {
    return target.set(
      (point.x - this.min.x) / (this.max.x - this.min.x),
      (point.y - this.min.y) / (this.max.y - this.min.y),
    );
  }

  intersectsBox(box: { min: Vector2Like; max: Vector2Like }): boolean {
    return box.max.x >= this.min.x && box.min.x <= this.max.x
      && box.max.y >= this.min.y && box.min.y <= this.max.y;
  }

  clampPoint(point: Vector2Like, target: Vector2): Vector2 {
    return target.copy(point).clamp(this.min, this.max);
  }

  distanceToPoint(point: Vector2Like): number {
    return this.clampPoint(point, _vector).distanceTo(point);
  }

  intersect(box: { min: Vector2Like; max: Vector2Like }): this {
    this.min.max(box.min);
    this.max.min(box.max);
    if (this.isEmpty()) this.makeEmpty();
    return this;
  }

  union(box: { min: Vector2Like; max: Vector2Like }): this {
    this.min.min(box.min);
    this.max.max(box.max);
    return this;
  }

  translate(offset: Vector2Like): this {
    this.min.add(offset);
    this.max.add(offset);
    return this;
  }

  equals(box: Box2): boolean {
    return box.min.equals(this.min) && box.max.equals(this.max);
  }
}

const _vector = new Vector2();
