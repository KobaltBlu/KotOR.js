import { MathUtils, Matrix4, Vector3, WebGLCoordinateSystem, type CoordinateSystem } from '@math';
import { Node } from '@gpu/scene/Node';

/**
 * A camera node: its view is the inverse of its world matrix and it looks
 * down -Z. Field names and matrix semantics match three's cameras (r186), so
 * game code that places cameras, reads their matrices and raycasts from them
 * keeps working; renderers derive their own projection from the parameters.
 */
export class Camera extends Node {
  readonly isCamera = true;
  type = 'Camera';
  readonly matrixWorldInverse = new Matrix4();
  readonly projectionMatrix = new Matrix4();
  readonly projectionMatrixInverse = new Matrix4();
  coordinateSystem: CoordinateSystem = WebGLCoordinateSystem;

  getWorldDirection(target: Vector3): Vector3 {
    super.getWorldDirection(target);
    return target.negate();
  }

  updateMatrixWorld(force?: boolean): void {
    super.updateMatrixWorld(force);
    this.matrixWorldInverse.copy(this.matrixWorld).invert();
  }

  updateWorldMatrix(updateParents?: boolean, updateChildren?: boolean, force = false): void {
    super.updateWorldMatrix(updateParents, updateChildren, force);
    this.matrixWorldInverse.copy(this.matrixWorld).invert();
  }

  updateProjectionMatrix(): void {}
}

/** A perspective camera: vertical field of view in degrees, aspect, near and far planes. */
export class PerspectiveCamera extends Camera {
  readonly isPerspectiveCamera = true;
  type = 'PerspectiveCamera';
  zoom = 1;

  constructor(public fov = 50, public aspect = 1, public near = 0.1, public far = 2000) {
    super();
    this.updateProjectionMatrix();
  }

  updateProjectionMatrix(): void {
    const top = this.near * Math.tan(MathUtils.DEG2RAD * 0.5 * this.fov) / this.zoom;
    const height = 2 * top;
    const width = this.aspect * height;
    const left = -0.5 * width;
    this.projectionMatrix.makePerspective(left, left + width, top, top - height, this.near, this.far, this.coordinateSystem);
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
}

/** An orthographic camera over a view rectangle, scaled by `zoom`. */
export class OrthographicCamera extends Camera {
  readonly isOrthographicCamera = true;
  type = 'OrthographicCamera';
  zoom = 1;

  constructor(public left = -1, public right = 1, public top = 1, public bottom = -1, public near = 0.1, public far = 2000) {
    super();
    this.updateProjectionMatrix();
  }

  updateProjectionMatrix(): void {
    const dx = (this.right - this.left) / (2 * this.zoom);
    const dy = (this.top - this.bottom) / (2 * this.zoom);
    const cx = (this.right + this.left) / 2;
    const cy = (this.top + this.bottom) / 2;
    this.projectionMatrix.makeOrthographic(cx - dx, cx + dx, cy + dy, cy - dy, this.near, this.far, this.coordinateSystem);
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
}
