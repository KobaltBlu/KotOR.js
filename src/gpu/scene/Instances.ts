import type { Sphere } from '@math';

/**
 * Per-instance data for an instanced mesh: `stride` floats per instance in a
 * storage buffer the shader reads at bind group 1 binding 1, indexed by
 * `instance_index` (0..count-1). Binding 0 is a uniform whose x is the
 * mesh's ObjectData index (the shader cannot derive it from instance_index).
 *
 * Instanced meshes are drawn dynamically: never bundled, GPU culled or
 * drawn into shadow maps. `count` may be lowered every frame to draw a prefix
 * (distance LOD); call markChanged() after editing `data`.
 */
export class Instances {
  /** Instances drawn this frame (a prefix of the data). */
  count: number;
  /** Bumped by markChanged(); the renderer re-uploads when it changes. */
  version = 0;
  /** Local-space bounds of every instance (culling); geometry bounds are used when null. */
  boundingSphere: Sphere | null = null;

  constructor(public data: Float32Array, readonly stride: number) {
    if (stride <= 0 || stride % 4 !== 0) throw new Error(`Instances stride must be a positive multiple of 4 floats (got ${stride})`);
    this.count = this.capacity;
  }

  /** Instances the data holds. */
  get capacity(): number {
    return Math.floor(this.data.length / this.stride);
  }

  markChanged(): void {
    this.version++;
  }
}
