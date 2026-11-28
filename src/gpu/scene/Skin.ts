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

  /** Copy one bone's matrix (column-major elements). */
  setBone(index: number, elements: ArrayLike<number>): void {
    this.palette.set(elements as ArrayLike<number>, index * 16);
  }
}
