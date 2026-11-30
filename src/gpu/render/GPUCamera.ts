import { Frustum, Matrix4, Vector3, WebGPUCoordinateSystem, MathUtils } from '@math';

/**
 * Camera matrices for the WebGPU renderer: [0,1] clip depth with reversed-Z
 * (near maps to 1, far to 0), so depth tests use 'greater' and the depth
 * buffer clears to 0.
 *
 * The camera is fed a world matrix (from a scene node or the game camera);
 * it does not own a transform.
 */
export class GPUCamera {
  readonly matrixWorld = new Matrix4();
  readonly viewMatrix = new Matrix4();
  readonly projectionMatrix = new Matrix4();
  readonly projectionMatrixInverse = new Matrix4();
  readonly viewProjectionMatrix = new Matrix4();
  readonly frustum = new Frustum();
  readonly position = new Vector3();

  constructor(
    public fov = 55,
    public aspect = 1,
    public near = 0.1,
    public far = 1000,
    public readonly reversedDepth = true,
  ) {
    this.updateProjectionMatrix();
  }

  updateProjectionMatrix(): void {
    const top = this.near * Math.tan(MathUtils.DEG2RAD * 0.5 * this.fov);
    const height = 2 * top;
    const width = this.aspect * height;
    const left = -0.5 * width;
    this.projectionMatrix.makePerspective(left, left + width, top, top - height, this.near, this.far, WebGPUCoordinateSystem, this.reversedDepth);
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }

  /** Set the camera's world transform and recompute view, view-projection and frustum. */
  setWorldMatrix(matrixWorld: Matrix4): void {
    this.matrixWorld.copy(matrixWorld);
    this.update();
  }

  update(): void {
    this.viewMatrix.copy(this.matrixWorld).invert();
    this.viewProjectionMatrix.multiplyMatrices(this.projectionMatrix, this.viewMatrix);
    this.frustum.setFromProjectionMatrix(this.viewProjectionMatrix, WebGPUCoordinateSystem, this.reversedDepth);
    this.position.setFromMatrixPosition(this.matrixWorld);
  }

  /** Depth-test compare function matching this camera's depth direction. */
  get depthCompare(): GPUCompareFunction {
    return this.reversedDepth ? 'greater' : 'less';
  }

  /** Depth clear value matching this camera's depth direction. */
  get depthClearValue(): number {
    return this.reversedDepth ? 0 : 1;
  }
}
