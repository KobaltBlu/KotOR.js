/**
 * 3x3 matrix, column-major storage. API-compatible with three.js `Matrix3`.
 *
 * Portions adapted from three.js (MIT License, Copyright 2010-2025 three.js authors).
 */
import type { Vector2Like } from './types';

export type Matrix3Tuple = [
  number, number, number,
  number, number, number,
  number, number, number,
];

interface Matrix3ColumnTarget {
  setFromMatrix3Column(m: Matrix3, index: number): unknown;
}

export class Matrix3 {
  declare readonly isMatrix3: true;
  static {
    (Matrix3.prototype as any).isMatrix3 = true;
  }

  elements: Matrix3Tuple;

  constructor(
    n11?: number, n12?: number, n13?: number,
    n21?: number, n22?: number, n23?: number,
    n31?: number, n32?: number, n33?: number,
  ) {
    this.elements = [1, 0, 0, 0, 1, 0, 0, 0, 1];
    if (n11 !== undefined) {
      (this.set as (...n: Array<number | undefined>) => this)(n11, n12, n13, n21, n22, n23, n31, n32, n33);
    }
  }

  set(
    n11: number, n12: number, n13: number,
    n21: number, n22: number, n23: number,
    n31: number, n32: number, n33: number,
  ): this {
    const te = this.elements;
    te[0] = n11; te[1] = n21; te[2] = n31;
    te[3] = n12; te[4] = n22; te[5] = n32;
    te[6] = n13; te[7] = n23; te[8] = n33;
    return this;
  }

  identity(): this {
    return this.set(1, 0, 0, 0, 1, 0, 0, 0, 1);
  }

  copy(m: { elements: ArrayLike<number> }): this {
    const te = this.elements;
    const me = m.elements;
    te[0] = me[0]; te[1] = me[1]; te[2] = me[2];
    te[3] = me[3]; te[4] = me[4]; te[5] = me[5];
    te[6] = me[6]; te[7] = me[7]; te[8] = me[8];
    return this;
  }

  extractBasis(xAxis: Matrix3ColumnTarget, yAxis: Matrix3ColumnTarget, zAxis: Matrix3ColumnTarget): this {
    xAxis.setFromMatrix3Column(this, 0);
    yAxis.setFromMatrix3Column(this, 1);
    zAxis.setFromMatrix3Column(this, 2);
    return this;
  }

  setFromMatrix4(m: { elements: ArrayLike<number> }): this {
    const me = m.elements;
    return this.set(
      me[0], me[4], me[8],
      me[1], me[5], me[9],
      me[2], me[6], me[10],
    );
  }

  multiply(m: Matrix3): this { return this.multiplyMatrices(this, m); }
  premultiply(m: Matrix3): this { return this.multiplyMatrices(m, this); }

  multiplyMatrices(a: Matrix3, b: Matrix3): this {
    const ae = a.elements;
    const be = b.elements;
    const te = this.elements;

    const a11 = ae[0], a12 = ae[3], a13 = ae[6];
    const a21 = ae[1], a22 = ae[4], a23 = ae[7];
    const a31 = ae[2], a32 = ae[5], a33 = ae[8];

    const b11 = be[0], b12 = be[3], b13 = be[6];
    const b21 = be[1], b22 = be[4], b23 = be[7];
    const b31 = be[2], b32 = be[5], b33 = be[8];

    te[0] = a11 * b11 + a12 * b21 + a13 * b31;
    te[3] = a11 * b12 + a12 * b22 + a13 * b32;
    te[6] = a11 * b13 + a12 * b23 + a13 * b33;

    te[1] = a21 * b11 + a22 * b21 + a23 * b31;
    te[4] = a21 * b12 + a22 * b22 + a23 * b32;
    te[7] = a21 * b13 + a22 * b23 + a23 * b33;

    te[2] = a31 * b11 + a32 * b21 + a33 * b31;
    te[5] = a31 * b12 + a32 * b22 + a33 * b32;
    te[8] = a31 * b13 + a32 * b23 + a33 * b33;

    return this;
  }

  multiplyScalar(s: number): this {
    const te = this.elements;
    te[0] *= s; te[3] *= s; te[6] *= s;
    te[1] *= s; te[4] *= s; te[7] *= s;
    te[2] *= s; te[5] *= s; te[8] *= s;
    return this;
  }

  determinant(): number {
    const te = this.elements;
    const a = te[0], b = te[1], c = te[2];
    const d = te[3], e = te[4], f = te[5];
    const g = te[6], h = te[7], i = te[8];
    return a * e * i - a * f * h - b * d * i + b * f * g + c * d * h - c * e * g;
  }

  invert(): this {
    const te = this.elements;
    const n11 = te[0], n21 = te[1], n31 = te[2];
    const n12 = te[3], n22 = te[4], n32 = te[5];
    const n13 = te[6], n23 = te[7], n33 = te[8];
    const t11 = n33 * n22 - n32 * n23;
    const t12 = n32 * n13 - n33 * n12;
    const t13 = n23 * n12 - n22 * n13;
    const det = n11 * t11 + n21 * t12 + n31 * t13;

    if (det === 0) return this.set(0, 0, 0, 0, 0, 0, 0, 0, 0);

    const detInv = 1 / det;
    te[0] = t11 * detInv;
    te[1] = (n31 * n23 - n33 * n21) * detInv;
    te[2] = (n32 * n21 - n31 * n22) * detInv;
    te[3] = t12 * detInv;
    te[4] = (n33 * n11 - n31 * n13) * detInv;
    te[5] = (n31 * n12 - n32 * n11) * detInv;
    te[6] = t13 * detInv;
    te[7] = (n21 * n13 - n23 * n11) * detInv;
    te[8] = (n22 * n11 - n21 * n12) * detInv;
    return this;
  }

  transpose(): this {
    let tmp: number;
    const m = this.elements;
    tmp = m[1]; m[1] = m[3]; m[3] = tmp;
    tmp = m[2]; m[2] = m[6]; m[6] = tmp;
    tmp = m[5]; m[5] = m[7]; m[7] = tmp;
    return this;
  }

  getNormalMatrix(matrix4: { elements: ArrayLike<number> }): this {
    return this.setFromMatrix4(matrix4).invert().transpose();
  }

  transposeIntoArray(r: { [index: number]: number }): this {
    const m = this.elements;
    r[0] = m[0]; r[1] = m[3]; r[2] = m[6];
    r[3] = m[1]; r[4] = m[4]; r[5] = m[7];
    r[6] = m[2]; r[7] = m[5]; r[8] = m[8];
    return this;
  }

  setUvTransform(tx: number, ty: number, sx: number, sy: number, rotation: number, cx: number, cy: number): this {
    const c = Math.cos(rotation);
    const s = Math.sin(rotation);
    return this.set(
      sx * c, sx * s, -sx * (c * cx + s * cy) + cx + tx,
      -sy * s, sy * c, -sy * (-s * cx + c * cy) + cy + ty,
      0, 0, 1,
    );
  }

  /** @deprecated Use premultiply(new Matrix3().makeScale(sx, sy)). */
  scale(sx: number, sy: number): this {
    this.premultiply(_m3.makeScale(sx, sy));
    return this;
  }

  /** @deprecated Use premultiply(new Matrix3().makeRotation(-theta)). */
  rotate(theta: number): this {
    this.premultiply(_m3.makeRotation(-theta));
    return this;
  }

  /** @deprecated Use premultiply(new Matrix3().makeTranslation(tx, ty)). */
  translate(tx: number, ty: number): this {
    this.premultiply(_m3.makeTranslation(tx, ty));
    return this;
  }

  makeTranslation(v: Vector2Like): this;
  makeTranslation(x: number, y: number): this;
  makeTranslation(x: number | Vector2Like, y?: number): this {
    if (typeof x === 'object') {
      this.set(1, 0, x.x, 0, 1, x.y, 0, 0, 1);
    } else {
      this.set(1, 0, x, 0, 1, y as number, 0, 0, 1);
    }
    return this;
  }

  makeRotation(theta: number): this {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    return this.set(c, -s, 0, s, c, 0, 0, 0, 1);
  }

  makeScale(x: number, y: number): this {
    return this.set(x, 0, 0, 0, y, 0, 0, 0, 1);
  }

  equals(matrix: { elements: ArrayLike<number> }): boolean {
    const te = this.elements;
    const me = matrix.elements;
    for (let i = 0; i < 9; i++) {
      if (te[i] !== me[i]) return false;
    }
    return true;
  }

  fromArray(array: ArrayLike<number>, offset = 0): this {
    for (let i = 0; i < 9; i++) {
      this.elements[i] = array[i + offset];
    }
    return this;
  }

  toArray(): Matrix3Tuple;
  toArray<T extends { [index: number]: number }>(array: T, offset?: number): T;
  toArray(array: any = [], offset = 0): any {
    const te = this.elements;
    for (let i = 0; i < 9; i++) array[offset + i] = te[i];
    return array;
  }

  clone(): this {
    return new (this.constructor as any)().fromArray(this.elements);
  }
}

const _m3 = new Matrix3();
