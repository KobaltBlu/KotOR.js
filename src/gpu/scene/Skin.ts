import type { Sphere } from '@math';

/**
 * Bone palette for a skinned mesh: one column-major mat4 per bone that takes
 * a vertex from the mesh's bind space to the mesh's local space (for three
 * conventions: bindMatrixInverse * bone.matrixWorld * boneInverse * bindMatrix).
 * The renderer skins the mesh's positions and normals on the GPU each frame.
 *
 * Geometry needs float32x4 `skinIndex` and `skinWeight` attributes.
 */
export class Skin {
  palette: Float32Array;
  /** Local-space bounds of the posed mesh (culling); geometry bounds are used when null. */
  boundingSphere: Sphere | null = null;

  constructor(public boneCount: number) {
    this.palette = new Float32Array(Math.max(1, boneCount) * 16);
    for (let i = 0; i < this.boneCount; i++) this.palette[i * 16] = this.palette[i * 16 + 5] = this.palette[i * 16 + 10] = this.palette[i * 16 + 15] = 1;
  }

  /**
   * Set one bone to toSkin * bone * inverse, all transforms (bottom row
   * 0 0 0 1), without a matrix between. Returns the squared length of its
   * translation.
   */
  setBoneProduct(index: number, toSkin: ArrayLike<number>, bone: ArrayLike<number>, inverse: ArrayLike<number>): number {
    const out = this.palette;
    const o = index * 16;
    const a11 = toSkin[0], a21 = toSkin[1], a31 = toSkin[2];
    const a12 = toSkin[4], a22 = toSkin[5], a32 = toSkin[6];
    const a13 = toSkin[8], a23 = toSkin[9], a33 = toSkin[10];
    let x = bone[0], y = bone[1], z = bone[2];
    const m11 = a11 * x + a12 * y + a13 * z, m21 = a21 * x + a22 * y + a23 * z, m31 = a31 * x + a32 * y + a33 * z;
    x = bone[4]; y = bone[5]; z = bone[6];
    const m12 = a11 * x + a12 * y + a13 * z, m22 = a21 * x + a22 * y + a23 * z, m32 = a31 * x + a32 * y + a33 * z;
    x = bone[8]; y = bone[9]; z = bone[10];
    const m13 = a11 * x + a12 * y + a13 * z, m23 = a21 * x + a22 * y + a23 * z, m33 = a31 * x + a32 * y + a33 * z;
    x = bone[12]; y = bone[13]; z = bone[14];
    const m14 = a11 * x + a12 * y + a13 * z + toSkin[12], m24 = a21 * x + a22 * y + a23 * z + toSkin[13], m34 = a31 * x + a32 * y + a33 * z + toSkin[14];
    x = inverse[0]; y = inverse[1]; z = inverse[2];
    out[o] = m11 * x + m12 * y + m13 * z;
    out[o + 1] = m21 * x + m22 * y + m23 * z;
    out[o + 2] = m31 * x + m32 * y + m33 * z;
    out[o + 3] = 0;
    x = inverse[4]; y = inverse[5]; z = inverse[6];
    out[o + 4] = m11 * x + m12 * y + m13 * z;
    out[o + 5] = m21 * x + m22 * y + m23 * z;
    out[o + 6] = m31 * x + m32 * y + m33 * z;
    out[o + 7] = 0;
    x = inverse[8]; y = inverse[9]; z = inverse[10];
    out[o + 8] = m11 * x + m12 * y + m13 * z;
    out[o + 9] = m21 * x + m22 * y + m23 * z;
    out[o + 10] = m31 * x + m32 * y + m33 * z;
    out[o + 11] = 0;
    x = inverse[12]; y = inverse[13]; z = inverse[14];
    const tx = m11 * x + m12 * y + m13 * z + m14;
    const ty = m21 * x + m22 * y + m23 * z + m24;
    const tz = m31 * x + m32 * y + m33 * z + m34;
    out[o + 12] = tx;
    out[o + 13] = ty;
    out[o + 14] = tz;
    out[o + 15] = 1;
    return tx * tx + ty * ty + tz * tz;
  }

  /** Copy one bone's matrix (column-major elements). */
  setBone(index: number, elements: ArrayLike<number>): void {
    this.palette.set(elements as ArrayLike<number>, index * 16);
  }
}
