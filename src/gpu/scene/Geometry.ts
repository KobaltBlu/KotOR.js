import { restingChanges } from './restingChanges';
import type { GeometryAllocation } from '../render/GeometryPool';
import { Box3, Sphere, Vector3 } from '@math';
import type { VertexAttributeSource } from '../render/VertexLayout';

export type VertexArray = Float32Array | Uint32Array | Int32Array | Uint16Array | Int16Array | Uint8Array | Int8Array;
export type IndexArray = Uint16Array | Uint32Array;

/**
 * A vertex stream. Interleaved streams share one `array` and set
 * `stride`/`offset` in bytes; the array is uploaded once.
 */
export interface GeometryAttribute extends VertexAttributeSource {
  array: VertexArray;
}

const _v = new Vector3();
const _box = new Box3();

/**
 * Vertex/index data for the WebGPU renderer.
 *
 * - `revision` changes when the layout changes (attributes added/removed,
 *   arrays replaced, index set): GPU buffers and pipelines are rebuilt.
 * - `version` changes when array contents change in place: buffers are
 *   re-uploaded, pipelines are kept.
 */
export class Geometry {
  readonly isGeometry = true;
  readonly attributes = new Map<string, GeometryAttribute>();
  index: IndexArray | null = null;
  /** Range of indices (indexed) or vertices (non-indexed) to draw. */
  drawRange = { start: 0, count: Infinity };
  /**
   * Indices (indexed) or vertices (non-indexed) at the end that only the
   * shadow pass draws: caps over openings the eye never sees (an open-bottomed
   * crate) that would otherwise let light through a solid object.
   */
  shadowCapCount = 0;
  /** Drawn from a render bundle (set by StaticBundles): its changes are counted below. */
  bundled = false;
  /** Bumped by every change of a bundled geometry's layout or data: while it stands, none of them has an upload due. */
  static bundledChanges = 0;
  private _total = 0;
  private _verticesOf = -1;
  private _vertices = 0;
  private _totalOf = -1;
  boundingSphere: Sphere | null = null;
  boundingBox: Box3 | null = null;
  revision = 0;
  version = 0;
  /** Drawn by a mesh at rest (RestingObjects): a change of its bounds is counted, here too. */
  resting = false;
  restless = 0;
  name = '';
  /** Its ranges in the pool that drew it last (kept by GeometryPool). */
  allocation: GeometryAllocation | null = null;

  setAttribute(name: string, array: VertexArray, itemSize: number, options: Partial<Omit<GeometryAttribute, 'array' | 'itemSize'>> = {}): this {
    this.attributes.set(name, { array, itemSize, ...options });
    this.revision++;
    if (this.bundled) Geometry.bundledChanges++;
    if (this.resting) this.woke();
    this.boundingSphere = null;
    this.boundingBox = null;
    return this;
  }

  private woke(): void {
    this.resting = false;
    this.restless++;
    restingChanges.count++;
  }

  getAttribute(name: string): GeometryAttribute | undefined {
    return this.attributes.get(name);
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name);
  }

  deleteAttribute(name: string): this {
    if (this.attributes.delete(name)) {
      this.revision++;
      if (this.bundled) Geometry.bundledChanges++;
    }
    return this;
  }

  setIndex(index: IndexArray | number[] | null): this {
    if (Array.isArray(index)) {
      const max = index.reduce((m, v) => Math.max(m, v), 0);
      index = max > 0xffff ? new Uint32Array(index) : new Uint16Array(index);
    }
    this.index = index;
    this.revision++;
    if (this.bundled) Geometry.bundledChanges++;
    return this;
  }

  /** Whether the skinning pass can read its streams, as of revision `skinnableOf` (kept by isSkinnable). */
  skinnable = false;
  skinnableOf = -1;

  /** The version every array was last taken to have changed in, and those of arrays changed alone since. */
  wholeVersion = 0;
  arrayVersions: Map<VertexArray, number> | null = null;

  /**
   * Call after editing attribute or index arrays in place. With `array`, only
   * that attribute's array changed and only it is uploaded again.
   */
  markDataChanged(array?: VertexArray): void {
    this.version++;
    if (array) (this.arrayVersions ??= new Map()).set(array, this.version);
    else this.wholeVersion = this.version;
    if (this.bundled) Geometry.bundledChanges++;
    if (this.resting) this.woke();
    this.boundingSphere = null;
    this.boundingBox = null;
  }

  get vertexCount(): number {
    if (this._verticesOf !== this.revision) {
      this._verticesOf = this.revision;
      this._vertices = this.countVertices();
    }
    return this._vertices;
  }

  private countVertices(): number {
    const position = this.attributes.get('position');
    if (!position) return 0;
    const stride = position.stride ? position.stride / position.array.BYTES_PER_ELEMENT : position.itemSize;
    return Math.floor(position.array.length / stride);
  }

  /** Number of indices (indexed) or vertices (non-indexed) a draw covers. */
  get drawCount(): number {
    const total = this.drawableCount;
    const start = Math.min(this.drawRange.start, total);
    return Math.max(0, Math.min(total - start, this.drawRange.count));
  }

  /** Indices or vertices the colour passes may draw: all but the shadow caps. */
  get drawableCount(): number {
    // Asked twice a draw: the arrays only change through a new revision.
    if (this._totalOf !== this.revision) {
      this._totalOf = this.revision;
      this._total = this.index ? this.index.length : this.vertexCount;
    }
    return Math.max(0, this._total - this.shadowCapCount);
  }

  /** What the shadow pass draws: the draw range, plus the caps when it reaches the end. */
  get shadowDrawCount(): number {
    const count = this.drawCount;
    const start = Math.min(this.drawRange.start, this.drawableCount);
    return start + count >= this.drawableCount ? count + this.shadowCapCount : count;
  }

  /** Visit each vertex position (float32 positions only). */
  forEachPosition(callback: (v: Vector3) => void): void {
    const position = this.attributes.get('position');
    if (!position || !(position.array instanceof Float32Array)) return;
    const array = position.array;
    const step = position.stride ? position.stride / 4 : position.itemSize;
    const offset = (position.offset ?? 0) / 4;
    for (let i = offset; i + 2 < array.length; i += step) callback(_v.set(array[i], array[i + 1], array[i + 2]));
  }

  computeBoundingBox(): Box3 {
    const box = this.boundingBox ??= new Box3();
    box.makeEmpty();
    this.forEachPosition((v) => { box.expandByPoint(v); });
    return box;
  }

  /** Sphere centred on the box centre with the tightest radius over all vertices. */
  computeBoundingSphere(): Sphere {
    const sphere = this.boundingSphere ??= new Sphere();
    // Plain loops: meshes rebuilt every frame (saber trails) come through here each time.
    const position = this.attributes.get('position');
    const array = position?.array;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    let step = 0, offset = 0;
    if (position && array instanceof Float32Array) {
      step = position.stride ? position.stride / 4 : position.itemSize;
      offset = (position.offset ?? 0) / 4;
      for (let i = offset; i + 2 < array.length; i += step) {
        const x = array[i], y = array[i + 1], z = array[i + 2];
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z);
        x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z);
      }
    }
    if (!step || x1 < x0 || y1 < y0 || z1 < z0) {
      sphere.center.set(0, 0, 0);
      sphere.radius = -1;
      return sphere;
    }
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, cz = (z0 + z1) * 0.5;
    let maxSq = 0;
    for (let i = offset; i + 2 < array!.length; i += step) {
      const dx = cx - (array![i] as number), dy = cy - (array![i + 1] as number), dz = cz - (array![i + 2] as number);
      maxSq = Math.max(maxSq, dx * dx + dy * dy + dz * dz);
    }
    sphere.center.set(cx, cy, cz);
    sphere.radius = Math.sqrt(maxSq);
    return sphere;
  }
}
