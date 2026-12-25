import type { Sphere } from '@math';

/** Bytes of a buffer that instances are read from. */
export interface InstanceRange {
  readonly offset: number;
  readonly size: number;
}

/**
 * Per-instance data for an instanced mesh: `stride` floats per instance in a
 * storage buffer the shader reads at bind group 1 binding 1, indexed by
 * `instance_index` (0..count-1). Binding 0 is a uniform whose x is the
 * mesh's ObjectData index (the shader cannot derive it from instance_index).
 *
 * Instanced meshes are drawn dynamically: never bundled, GPU culled or
 * drawn into shadow maps. `count` may be lowered every frame to draw a prefix
 * (distance LOD); call markChanged() after editing `data`. With `indirect`
 * set, the instance count comes from the GPU instead (`count` > 0 just
 * keeps the mesh drawn).
 *
 * `Instances.fromBuffer` wraps storage the GPU itself writes (a compute
 * simulation): the renderer binds that buffer as is and never uploads.
 */
export class Instances {
  /** Instances drawn this frame (a prefix of the data). */
  count: number;
  /** Bumped by markChanged(); the renderer re-uploads when it changes. */
  version = 0;
  /** Local-space bounds of every instance (culling); geometry bounds are used when null. */
  boundingSphere: Sphere | null = null;
  /** GPU-owned storage bound instead of `data` (null: upload `data`). */
  buffer: GPUBuffer | null = null;
  /**
   * Indirect draw arguments the GPU fills with the instance count (a compute
   * pass culling into `buffer`); null draws `count` directly. Each frame the
   * mesh is drawn, the renderer writes the arguments' other fields (index
   * count, first index, base vertex) and an instance count of 0 before any
   * compute job runs. The buffer needs INDIRECT and COPY_DST usage.
   *
   * Where indirect draws are off (Renderer.indirectDraws), the mesh draws
   * `count` instances directly instead, and the buffer (with STORAGE usage)
   * is bound at group 1 binding 2: the shader must skip instances at or past
   * its u32 1, the GPU's count.
   */
  indirect: GPUBuffer | null = null;
  /** The part of `buffer` the shader sees (offset a multiple of 256); null for all of it. */
  range: InstanceRange | null = null;
  private externalCapacity = -1;

  /** Instances read from a GPU buffer holding `capacity` records of `stride` floats. */
  static fromBuffer(buffer: GPUBuffer, capacity: number, stride: number, range: InstanceRange | null = null): Instances {
    const instances = new Instances(new Float32Array(0), stride);
    instances.buffer = buffer;
    instances.range = range;
    instances.externalCapacity = Math.max(0, capacity | 0);
    instances.count = instances.capacity;
    return instances;
  }

  constructor(public data: Float32Array, readonly stride: number) {
    if (stride <= 0 || stride % 4 !== 0) throw new Error(`Instances stride must be a positive multiple of 4 floats (got ${stride})`);
    this.count = this.capacity;
  }

  /** Point at another GPU buffer, or part of one, holding `capacity` records (it grew or moved). */
  setBuffer(buffer: GPUBuffer, capacity: number, range: InstanceRange | null = null): void {
    this.buffer = buffer;
    this.range = range;
    this.externalCapacity = Math.max(0, capacity | 0);
    this.version++;
  }

  /** Instances the data holds. */
  get capacity(): number {
    return this.externalCapacity >= 0 ? this.externalCapacity : Math.floor(this.data.length / this.stride);
  }

  markChanged(): void {
    this.version++;
  }
}
