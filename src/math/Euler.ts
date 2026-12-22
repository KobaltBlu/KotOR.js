/**
 * Euler angles (radians) with rotation order. API-compatible with three.js `Euler`.
 *
 * Portions adapted from three.js (MIT License, Copyright 2010-2025 three.js authors).
 */
import { Quaternion } from './Quaternion';
import { Matrix4 } from './Matrix4';
import { clamp } from './MathUtils';
import type { EulerLike, QuaternionLike, Vector3Like } from './types';

export type EulerOrder = 'XYZ' | 'YXZ' | 'ZXY' | 'ZYX' | 'YZX' | 'XZY';
export type EulerTuple = [number, number, number, EulerOrder?];

export class Euler {
  static DEFAULT_ORDER: EulerOrder = 'XYZ';

  readonly isEuler: true;

  _x: number;
  _y: number;
  _z: number;
  _order: EulerOrder;
  /**
   * The angles are behind their source (see {@link _onResolve}): reading them
   * recomputes them first. A node marks its rotation stale when its
   * quaternion changes rather than converting on every write.
   */
  _stale = false;

  constructor(x = 0, y = 0, z = 0, order: EulerOrder = Euler.DEFAULT_ORDER) {
    this.isEuler = true;
    this._x = x;
    this._y = y;
    this._z = z;
    this._order = order;
  }

  get x(): number { if (this._stale) this._resolve(); return this._x; }
  set x(value: number) { if (this._stale) this._resolve(); this._x = value; this._onChangeCallback(); }
  get y(): number { if (this._stale) this._resolve(); return this._y; }
  set y(value: number) { if (this._stale) this._resolve(); this._y = value; this._onChangeCallback(); }
  get z(): number { if (this._stale) this._resolve(); return this._z; }
  set z(value: number) { if (this._stale) this._resolve(); this._z = value; this._onChangeCallback(); }
  get order(): EulerOrder { return this._order; }
  set order(value: EulerOrder) { if (this._stale) this._resolve(); this._order = value; this._onChangeCallback(); }

  set(x: number, y: number, z: number, order: EulerOrder = this._order): this {
    this._stale = false;
    this._x = x;
    this._y = y;
    this._z = z;
    this._order = order;
    this._onChangeCallback();
    return this;
  }

  clone(): this {
    if (this._stale) this._resolve();
    return new (this.constructor as any)(this._x, this._y, this._z, this._order);
  }

  copy(euler: EulerLike): this {
    this._stale = false;
    this._x = euler.x;
    this._y = euler.y;
    this._z = euler.z;
    this._order = euler.order as EulerOrder;
    this._onChangeCallback();
    return this;
  }

  setFromRotationMatrix(
    m: Matrix4 | { elements: ArrayLike<number> },
    order: EulerOrder = this._order,
    update = true,
  ): this {
    this._stale = false;
    const te = m.elements;
    const m11 = te[0], m12 = te[4], m13 = te[8];
    const m21 = te[1], m22 = te[5], m23 = te[9];
    const m31 = te[2], m32 = te[6], m33 = te[10];

    switch (order) {
      case 'XYZ':
        this._y = Math.asin(clamp(m13, -1, 1));
        if (Math.abs(m13) < 0.9999999) {
          this._x = Math.atan2(-m23, m33);
          this._z = Math.atan2(-m12, m11);
        } else {
          this._x = Math.atan2(m32, m22);
          this._z = 0;
        }
        break;
      case 'YXZ':
        this._x = Math.asin(-clamp(m23, -1, 1));
        if (Math.abs(m23) < 0.9999999) {
          this._y = Math.atan2(m13, m33);
          this._z = Math.atan2(m21, m22);
        } else {
          this._y = Math.atan2(-m31, m11);
          this._z = 0;
        }
        break;
      case 'ZXY':
        this._x = Math.asin(clamp(m32, -1, 1));
        if (Math.abs(m32) < 0.9999999) {
          this._y = Math.atan2(-m31, m33);
          this._z = Math.atan2(-m12, m22);
        } else {
          this._y = 0;
          this._z = Math.atan2(m21, m11);
        }
        break;
      case 'ZYX':
        this._y = Math.asin(-clamp(m31, -1, 1));
        if (Math.abs(m31) < 0.9999999) {
          this._x = Math.atan2(m32, m33);
          this._z = Math.atan2(m21, m11);
        } else {
          this._x = 0;
          this._z = Math.atan2(-m12, m22);
        }
        break;
      case 'YZX':
        this._z = Math.asin(clamp(m21, -1, 1));
        if (Math.abs(m21) < 0.9999999) {
          this._x = Math.atan2(-m23, m22);
          this._y = Math.atan2(-m31, m11);
        } else {
          this._x = 0;
          this._y = Math.atan2(m13, m33);
        }
        break;
      case 'XZY':
        this._z = Math.asin(-clamp(m12, -1, 1));
        if (Math.abs(m12) < 0.9999999) {
          this._x = Math.atan2(m32, m22);
          this._y = Math.atan2(m13, m11);
        } else {
          this._x = Math.atan2(-m23, m33);
          this._y = 0;
        }
        break;
      default:
        console.warn('Euler: .setFromRotationMatrix() encountered an unknown order: ' + order);
    }

    this._order = order;
    if (update === true) this._onChangeCallback();
    return this;
  }

  setFromQuaternion(q: QuaternionLike, order?: EulerOrder, update?: boolean): this {
    _matrix.makeRotationFromQuaternion(q);
    return this.setFromRotationMatrix(_matrix, order, update);
  }

  setFromVector3(v: Vector3Like, order: EulerOrder = this._order): this {
    return this.set(v.x, v.y, v.z, order);
  }

  reorder(newOrder: EulerOrder): this {
    if (this._stale) this._resolve();
    _quaternion.setFromEuler(this);
    return this.setFromQuaternion(_quaternion, newOrder);
  }

  equals(euler: EulerLike): boolean {
    if (this._stale) this._resolve();
    return euler.x === this._x && euler.y === this._y && euler.z === this._z && euler.order === this._order;
  }

  fromArray(array: EulerTuple | ArrayLike<any>): this {
    this._stale = false;
    this._x = array[0];
    this._y = array[1];
    this._z = array[2];
    if (array[3] !== undefined) this._order = array[3];
    this._onChangeCallback();
    return this;
  }

  toArray(array: Partial<EulerTuple> | Array<number | string | undefined> = [], offset = 0): EulerTuple {
    if (this._stale) this._resolve();
    const out = array as any[];
    out[offset] = this._x;
    out[offset + 1] = this._y;
    out[offset + 2] = this._z;
    out[offset + 3] = this._order;
    return out as EulerTuple;
  }

  _onChange(callback: () => void): this {
    this._onChangeCallback = callback;
    return this;
  }

  _onChangeCallback(): void {}

  /** How stale angles are brought up to date (see {@link _stale}). */
  _onResolve(callback: () => void): this {
    this._resolveCallback = callback;
    return this;
  }

  _resolveCallback(): void {}

  _resolve(): void {
    this._stale = false;
    this._resolveCallback();
  }

  *[Symbol.iterator](): Generator<string | number, void> {
    if (this._stale) this._resolve();
    yield this._x;
    yield this._y;
    yield this._z;
    yield this._order;
  }
}

const _matrix = new Matrix4();
const _quaternion = new Quaternion();
