import { Quaternion, Vector3, type Matrix4 } from "@math";

/**
 * Where a world matrix puts and turns things, worked out again only once the
 * matrix changes: most emitters and cloths hang on something that stands still.
 */
export class HeldPose {
  readonly position = new Vector3();
  readonly rotation = new Quaternion();
  readonly scale = new Vector3(1, 1, 1);
  private readonly read = new Float64Array(16).fill(NaN);

  /** Bring the pose up to date with `matrix`; false when it was already. */
  follow(matrix: Matrix4): boolean {
    const from = matrix.elements, read = this.read;
    let i = 0;
    while (i < 16 && from[i] === read[i]) i++;
    if (i === 16) return false;
    for (; i < 16; i++) read[i] = from[i];
    matrix.decompose(this.position, this.rotation, this.scale);
    return true;
  }
}
