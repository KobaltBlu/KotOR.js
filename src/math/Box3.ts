/**
 * Axis-aligned bounding box in 3D. API-compatible with three.js `Box3`.
 *
 * `setFromObject` / `expandByObject` accept any scene node with the
 * three.js-style shape (matrixWorld, geometry, children), so they keep
 * working with both the three.js and the WebGPU scene graph.
 *
 * Portions adapted from three.js (MIT License, Copyright 2010-2025 three.js authors).
 */
import { Vector3 } from './Vector3';
import type { Matrix4 } from './Matrix4';
import type { Plane } from './Plane';
import type { Sphere } from './Sphere';
import type { Triangle } from './Triangle';
import type { BufferAttributeLike, Vector3Like } from './types';

/** Minimal scene-node shape that Box3.expandByObject understands. */
export interface BoundableObject {
  matrixWorld: { elements: ArrayLike<number> };
  children: ArrayLike<BoundableObject>;
  updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void;
  geometry?: {
    boundingBox: { min: Vector3Like; max: Vector3Like } | null;
    computeBoundingBox(): void;
    getAttribute(name: string): BufferAttributeLike | undefined;
  };
  boundingBox?: { min: Vector3Like; max: Vector3Like } | null;
  computeBoundingBox?(): void;
  isMesh?: boolean;
  isInstancedMesh?: boolean;
  getVertexPosition?(index: number, target: Vector3): Vector3;
}

export class Box3 {
  readonly isBox3: boolean;

  min: Vector3;
  max: Vector3;

  constructor(
    min: Vector3 = new Vector3(+Infinity, +Infinity, +Infinity),
    max: Vector3 = new Vector3(-Infinity, -Infinity, -Infinity),
  ) {
    this.isBox3 = true;
    this.min = min;
    this.max = max;
  }

  set(min: Vector3Like, max: Vector3Like): this {
    this.min.copy(min);
    this.max.copy(max);
    return this;
  }

  setFromArray(array: ArrayLike<number>): this {
    this.makeEmpty();
    for (let i = 0, il = array.length; i < il; i += 3) {
      this.expandByPoint(_vector.fromArray(array, i));
    }
    return this;
  }

  setFromBufferAttribute(attribute: BufferAttributeLike): this {
    this.makeEmpty();
    for (let i = 0, il = attribute.count; i < il; i++) {
      this.expandByPoint(_vector.fromBufferAttribute(attribute, i));
    }
    return this;
  }

  setFromPoints(points: ArrayLike<Vector3Like>): this {
    this.makeEmpty();
    for (let i = 0, il = points.length; i < il; i++) {
      this.expandByPoint(points[i]);
    }
    return this;
  }

  setFromCenterAndSize(center: Vector3Like, size: Vector3Like): this {
    const halfSize = _vector.copy(size).multiplyScalar(0.5);
    this.min.copy(center).sub(halfSize);
    this.max.copy(center).add(halfSize);
    return this;
  }

  setFromObject(object: BoundableObject | any, precise = false): this {
    this.makeEmpty();
    return this.expandByObject(object, precise);
  }

  clone(): this {
    return new (this.constructor as any)().copy(this);
  }

  copy(box: { min: Vector3Like; max: Vector3Like }): this {
    this.min.copy(box.min);
    this.max.copy(box.max);
    return this;
  }

  makeEmpty(): this {
    this.min.x = this.min.y = this.min.z = +Infinity;
    this.max.x = this.max.y = this.max.z = -Infinity;
    return this;
  }

  isEmpty(): boolean {
    return this.max.x < this.min.x || this.max.y < this.min.y || this.max.z < this.min.z;
  }

  getCenter(target: Vector3): Vector3 {
    return this.isEmpty() ? target.set(0, 0, 0) : target.addVectors(this.min, this.max).multiplyScalar(0.5);
  }

  getSize(target: Vector3): Vector3 {
    return this.isEmpty() ? target.set(0, 0, 0) : target.subVectors(this.max, this.min);
  }

  expandByPoint(point: Vector3Like): this {
    this.min.min(point);
    this.max.max(point);
    return this;
  }

  expandByVector(vector: Vector3Like): this {
    this.min.sub(vector);
    this.max.add(vector);
    return this;
  }

  expandByScalar(scalar: number): this {
    this.min.addScalar(-scalar);
    this.max.addScalar(scalar);
    return this;
  }

  expandByObject(object: BoundableObject | any, precise = false): this {
    object.updateWorldMatrix(false, false);
    const geometry = object.geometry;

    if (geometry !== undefined) {
      const positionAttribute = geometry.getAttribute('position');

      if (precise === true && positionAttribute !== undefined && object.isInstancedMesh !== true) {
        for (let i = 0, l = positionAttribute.count; i < l; i++) {
          if (object.isMesh === true) {
            object.getVertexPosition(i, _vector);
          } else {
            _vector.fromBufferAttribute(positionAttribute, i);
          }
          _vector.applyMatrix4(object.matrixWorld);
          this.expandByPoint(_vector);
        }
      } else {
        if (object.boundingBox !== undefined) {
          if (object.boundingBox === null) {
            object.computeBoundingBox();
          }
          _box.copy(object.boundingBox);
        } else {
          if (geometry.boundingBox === null) {
            geometry.computeBoundingBox();
          }
          _box.copy(geometry.boundingBox);
        }
        _box.applyMatrix4(object.matrixWorld);
        this.union(_box);
      }
    }

    const children = object.children;
    for (let i = 0, l = children.length; i < l; i++) {
      this.expandByObject(children[i], precise);
    }
    return this;
  }

  containsPoint(point: Vector3Like): boolean {
    return point.x >= this.min.x && point.x <= this.max.x
      && point.y >= this.min.y && point.y <= this.max.y
      && point.z >= this.min.z && point.z <= this.max.z;
  }

  containsBox(box: Box3): boolean {
    return this.min.x <= box.min.x && box.max.x <= this.max.x
      && this.min.y <= box.min.y && box.max.y <= this.max.y
      && this.min.z <= box.min.z && box.max.z <= this.max.z;
  }

  getParameter(point: Vector3Like, target: Vector3): Vector3 {
    return target.set(
      (point.x - this.min.x) / (this.max.x - this.min.x),
      (point.y - this.min.y) / (this.max.y - this.min.y),
      (point.z - this.min.z) / (this.max.z - this.min.z),
    );
  }

  intersectsBox(box: { min: Vector3Like; max: Vector3Like }): boolean {
    return box.max.x >= this.min.x && box.min.x <= this.max.x
      && box.max.y >= this.min.y && box.min.y <= this.max.y
      && box.max.z >= this.min.z && box.min.z <= this.max.z;
  }

  intersectsSphere(sphere: Sphere | { center: Vector3Like; radius: number }): boolean {
    this.clampPoint(sphere.center, _vector);
    return _vector.distanceToSquared(sphere.center) <= sphere.radius * sphere.radius;
  }

  intersectsPlane(plane: Plane | { normal: Vector3Like; constant: number }): boolean {
    let min: number, max: number;

    if (plane.normal.x > 0) {
      min = plane.normal.x * this.min.x;
      max = plane.normal.x * this.max.x;
    } else {
      min = plane.normal.x * this.max.x;
      max = plane.normal.x * this.min.x;
    }

    if (plane.normal.y > 0) {
      min += plane.normal.y * this.min.y;
      max += plane.normal.y * this.max.y;
    } else {
      min += plane.normal.y * this.max.y;
      max += plane.normal.y * this.min.y;
    }

    if (plane.normal.z > 0) {
      min += plane.normal.z * this.min.z;
      max += plane.normal.z * this.max.z;
    } else {
      min += plane.normal.z * this.max.z;
      max += plane.normal.z * this.min.z;
    }

    return min <= -plane.constant && max >= -plane.constant;
  }

  intersectsTriangle(triangle: Triangle | { a: Vector3Like; b: Vector3Like; c: Vector3Like }): boolean {
    if (this.isEmpty()) {
      return false;
    }

    this.getCenter(_center);
    _extents.subVectors(this.max, _center);

    _v0.subVectors(triangle.a, _center);
    _v1.subVectors(triangle.b, _center);
    _v2.subVectors(triangle.c, _center);

    _f0.subVectors(_v1, _v0);
    _f1.subVectors(_v2, _v1);
    _f2.subVectors(_v0, _v2);

    let axes = [
      0, -_f0.z, _f0.y, 0, -_f1.z, _f1.y, 0, -_f2.z, _f2.y,
      _f0.z, 0, -_f0.x, _f1.z, 0, -_f1.x, _f2.z, 0, -_f2.x,
      -_f0.y, _f0.x, 0, -_f1.y, _f1.x, 0, -_f2.y, _f2.x, 0,
    ];
    if (!satForAxes(axes, _v0, _v1, _v2, _extents)) {
      return false;
    }

    axes = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    if (!satForAxes(axes, _v0, _v1, _v2, _extents)) {
      return false;
    }

    _triangleNormal.crossVectors(_f0, _f1);
    axes = [_triangleNormal.x, _triangleNormal.y, _triangleNormal.z];
    return satForAxes(axes, _v0, _v1, _v2, _extents);
  }

  clampPoint(point: Vector3Like, target: Vector3): Vector3 {
    return target.copy(point).clamp(this.min, this.max);
  }

  distanceToPoint(point: Vector3Like): number {
    return this.clampPoint(point, _vector).distanceTo(point);
  }

  getBoundingSphere(target: Sphere): Sphere {
    if (this.isEmpty()) {
      target.makeEmpty();
    } else {
      this.getCenter(target.center);
      target.radius = this.getSize(_vector).length() * 0.5;
    }
    return target;
  }

  intersect(box: { min: Vector3Like; max: Vector3Like }): this {
    this.min.max(box.min);
    this.max.min(box.max);
    if (this.isEmpty()) this.makeEmpty();
    return this;
  }

  union(box: { min: Vector3Like; max: Vector3Like }): this {
    this.min.min(box.min);
    this.max.max(box.max);
    return this;
  }

  applyMatrix4(matrix: Matrix4 | { elements: ArrayLike<number> }): this {
    if (this.isEmpty()) return this;
    const e = matrix.elements;
    if (e[3] === 0 && e[7] === 0 && e[11] === 0 && e[15] === 1) {
      // A transform: each corner's x is a sum of one term an axis, so the least
      // sum is the sum of the least terms (and the same for y, z and the greatest).
      const { x: x0, y: y0, z: z0 } = this.min;
      const { x: x1, y: y1, z: z1 } = this.max;
      for (let row = 0; row < 3; row++) {
        const ax = e[row] * x0, bx = e[row] * x1;
        const ay = e[4 + row] * y0, by = e[4 + row] * y1;
        const az = e[8 + row] * z0, bz = e[8 + row] * z1;
        const t = e[12 + row];
        const low = Math.min(ax, bx) + Math.min(ay, by) + Math.min(az, bz) + t;
        const high = Math.max(ax, bx) + Math.max(ay, by) + Math.max(az, bz) + t;
        if (row === 0) { this.min.x = low; this.max.x = high; }
        else if (row === 1) { this.min.y = low; this.max.y = high; }
        else { this.min.z = low; this.max.z = high; }
      }
      return this;
    }
    _points[0].set(this.min.x, this.min.y, this.min.z).applyMatrix4(matrix);
    _points[1].set(this.min.x, this.min.y, this.max.z).applyMatrix4(matrix);
    _points[2].set(this.min.x, this.max.y, this.min.z).applyMatrix4(matrix);
    _points[3].set(this.min.x, this.max.y, this.max.z).applyMatrix4(matrix);
    _points[4].set(this.max.x, this.min.y, this.min.z).applyMatrix4(matrix);
    _points[5].set(this.max.x, this.min.y, this.max.z).applyMatrix4(matrix);
    _points[6].set(this.max.x, this.max.y, this.min.z).applyMatrix4(matrix);
    _points[7].set(this.max.x, this.max.y, this.max.z).applyMatrix4(matrix);
    this.setFromPoints(_points);
    return this;
  }

  translate(offset: Vector3Like): this {
    this.min.add(offset);
    this.max.add(offset);
    return this;
  }

  equals(box: Box3): boolean {
    return box.min.equals(this.min) && box.max.equals(this.max);
  }

  toJSON(): { min: number[]; max: number[] } {
    return {
      min: this.min.toArray(),
      max: this.max.toArray(),
    };
  }

  fromJSON(json: { min: ArrayLike<number>; max: ArrayLike<number> }): this {
    this.min.fromArray(json.min);
    this.max.fromArray(json.max);
    return this;
  }
}

const _points = [
  new Vector3(), new Vector3(), new Vector3(), new Vector3(),
  new Vector3(), new Vector3(), new Vector3(), new Vector3(),
];
const _vector = new Vector3();
const _box = new Box3();
const _v0 = new Vector3();
const _v1 = new Vector3();
const _v2 = new Vector3();
const _f0 = new Vector3();
const _f1 = new Vector3();
const _f2 = new Vector3();
const _center = new Vector3();
const _extents = new Vector3();
const _triangleNormal = new Vector3();
const _testAxis = new Vector3();

function satForAxes(axes: number[], v0: Vector3, v1: Vector3, v2: Vector3, extents: Vector3): boolean {
  for (let i = 0, j = axes.length - 3; i <= j; i += 3) {
    _testAxis.fromArray(axes, i);
    const r = extents.x * Math.abs(_testAxis.x) + extents.y * Math.abs(_testAxis.y) + extents.z * Math.abs(_testAxis.z);
    const p0 = v0.dot(_testAxis);
    const p1 = v1.dot(_testAxis);
    const p2 = v2.dot(_testAxis);
    if (Math.max(-Math.max(p0, p1, p2), Math.min(p0, p1, p2)) > r) {
      return false;
    }
  }
  return true;
}
