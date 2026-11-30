/**
 * Structural "like" types used by the math library. They let math classes
 * accept any object with the right shape (including three.js objects while
 * both libraries coexist) without importing a renderer.
 */

export interface Vector2Like {
  x: number;
  y: number;
}

export interface Vector3Like {
  x: number;
  y: number;
  z: number;
}

export interface Vector4Like {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface QuaternionLike {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface ColorLike {
  r: number;
  g: number;
  b: number;
}

export interface ArrayLikeWritable {
  [index: number]: number;
  length: number;
}

/** Minimal view of a vertex attribute (three's BufferAttribute satisfies this). */
export interface BufferAttributeLike {
  readonly count: number;
  readonly itemSize: number;
  getX(index: number): number;
  getY(index: number): number;
  getZ(index: number): number;
  getW(index: number): number;
}

/** Minimal view of a camera for project/unproject and raycasting. */
export interface CameraLike {
  matrixWorld: { elements: ArrayLike<number> };
  matrixWorldInverse: { elements: ArrayLike<number> };
  projectionMatrix: { elements: ArrayLike<number> };
  projectionMatrixInverse: { elements: ArrayLike<number> };
  isPerspectiveCamera?: boolean;
  isOrthographicCamera?: boolean;
  near?: number;
  far?: number;
}

/** Coordinate systems for projection matrices (values match three.js). */
export const WebGLCoordinateSystem = 2000;
export const WebGPUCoordinateSystem = 2001;
export type CoordinateSystem = typeof WebGLCoordinateSystem | typeof WebGPUCoordinateSystem;

export interface EulerLike {
  x: number;
  y: number;
  z: number;
  order: string;
}
