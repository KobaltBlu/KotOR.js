import { Quaternion, Sphere, Vector3 } from '@math';

/** Floats per vertex in a dangly mesh's simulation state. */
export const DANGLY_STATE_FLOATS = 16;

export enum DanglyMode {
  /** Re-emit the current shape without integrating. */
  Hold = 0,
  /** Integrate one step with this frame's inputs. */
  Step = 1,
  /** Snap every vertex back to rest. */
  Reset = 2,
}

/**
 * Spring-and-wind simulated vertices for a dangly mesh (cloth, hair),
 * integrated on the GPU in the skinning pass. Each vertex springs back to its
 * rest position within a displacement limit scaled by its constraint weight
 * (0 = pinned; 255 = no travel). The owner sets the frame's inputs in mesh
 * local space with `step` (or `reset`) before the frame is rendered.
 *
 * State per vertex (16 floats): rest xyz + weight, normal, position, velocity.
 */
export class Dangly {
  readonly vertexCount: number;
  /** Initial simulation state uploaded when the mesh is first drawn. */
  readonly initialState: Float32Array;
  /** Local-space bounds including the displacement limit (culling). */
  readonly boundingSphere: Sphere | null;

  mode: DanglyMode = DanglyMode.Reset;
  dt = 0;
  /** Rotation from last frame's mesh orientation to this frame's. */
  readonly deltaQuaternion = new Quaternion();
  /** Last frame's mesh origin relative to this frame's, in local space. */
  readonly parentDelta = new Vector3();
  /** Wind displacement in local space (scaled per vertex by its travel limit). */
  readonly wind = new Vector3();

  /** Gives the wind once this step is drawn (stepAgain). */
  private lateWind: ((out: Vector3) => void) | null = null;

  /** GPU-side state, owned by the renderer. */
  gpuState: { dispose(): void } | null = null;

  constructor(
    positions: ArrayLike<number>,
    normals: ArrayLike<number> | null,
    weights: ArrayLike<number>,
    public displacement: number,
    public tightness: number,
    public period: number,
    restSphere: Sphere | null = null,
  ) {
    const count = Math.floor(positions.length / 3);
    this.vertexCount = count;
    const state = new Float32Array(count * DANGLY_STATE_FLOATS);
    for (let i = 0; i < count; i++) {
      const o = i * DANGLY_STATE_FLOATS;
      const x = positions[i * 3], y = positions[i * 3 + 1], z = positions[i * 3 + 2];
      state[o] = x; state[o + 1] = y; state[o + 2] = z;
      state[o + 3] = weights[i] ?? 255;
      if (normals) { state[o + 4] = normals[i * 3]; state[o + 5] = normals[i * 3 + 1]; state[o + 6] = normals[i * 3 + 2]; } else state[o + 6] = 1;
      state[o + 8] = x; state[o + 9] = y; state[o + 10] = z;
    }
    this.initialState = state;
    this.boundingSphere = restSphere ? new Sphere(restSphere.center.clone(), restSphere.radius + Math.abs(displacement)) : null;
  }

  /** Integrate one step this frame. */
  step(dt: number, deltaQuaternion: Quaternion, parentDelta: Vector3, wind: Vector3): void {
    this.mode = DanglyMode.Step;
    this.dt = dt;
    this.deltaQuaternion.copy(deltaQuaternion);
    this.parentDelta.copy(parentDelta);
    this.wind.copy(wind);
    this.lateWind = null;
  }

  /**
   * Integrate one step with the last one's motion: the mesh stands still.
   * Most cloth in a room is out of view, so `wind` is only asked for the
   * step's wind when the mesh is drawn (settleWind).
   */
  stepAgain(dt: number, wind: (out: Vector3) => void): void {
    this.mode = DanglyMode.Step;
    this.dt = dt;
    this.lateWind = wind;
  }

  /** Bring `wind` up to date with the last step. */
  settleWind(): void {
    const late = this.lateWind;
    if (late === null) return;
    this.lateWind = null;
    late(this.wind);
  }

  /** Snap back to rest this frame; the vertices keep their speed. */
  reset(): void {
    this.mode = DanglyMode.Reset;
    this.lateWind = null;
  }

  dispose(): void {
    this.gpuState?.dispose();
    this.gpuState = null;
  }
}
