import { Buffer } from '../core/Buffer';
import { BufferUsage } from '../core/constants';
import type { Geometry, VertexArray } from '../scene/Geometry';

/** GPU buffers for one Geometry. */
export interface GeometryRecord {
  revision: number;
  version: number;
  /** Buffer feeding each attribute (interleaved attributes share one). */
  attributeBuffers: Map<string, Buffer>;
  index: Buffer | null;
  indexFormat: GPUIndexFormat | undefined;
}

/**
 * Uploads geometry on first use and keeps it in sync: a new `revision`
 * rebuilds the buffers, a new `version` rewrites them in place.
 * (Phase 4 replaces per-geometry buffers with a shared geometry pool.)
 */
export class GeometryCache {
  private readonly records = new WeakMap<Geometry, GeometryRecord>();
  private readonly live = new Set<GeometryRecord>();

  constructor(readonly device: GPUDevice) {}

  get(geometry: Geometry): GeometryRecord {
    let record = this.records.get(geometry);
    if (record && record.revision === geometry.revision) {
      if (record.version !== geometry.version) this.rewrite(geometry, record);
      return record;
    }
    if (record) this.disposeRecord(record);
    record = this.create(geometry);
    this.records.set(geometry, record);
    this.live.add(record);
    return record;
  }

  delete(geometry: Geometry): void {
    const record = this.records.get(geometry);
    if (!record) return;
    this.disposeRecord(record);
    this.records.delete(geometry);
  }

  dispose(): void {
    for (const record of this.live) this.disposeRecordBuffers(record);
    this.live.clear();
  }

  private create(geometry: Geometry): GeometryRecord {
    const byArray = new Map<VertexArray, Buffer>();
    const attributeBuffers = new Map<string, Buffer>();
    for (const [name, attribute] of geometry.attributes) {
      let buffer = byArray.get(attribute.array);
      if (!buffer) {
        buffer = Buffer.fromTypedArray(this.device, attribute.array, BufferUsage.VERTEX, `${geometry.name || 'geometry'}:${name}`);
        byArray.set(attribute.array, buffer);
      }
      attributeBuffers.set(name, buffer);
    }
    const index = geometry.index ? Buffer.fromTypedArray(this.device, geometry.index, BufferUsage.INDEX, `${geometry.name || 'geometry'}:index`) : null;
    return {
      revision: geometry.revision,
      version: geometry.version,
      attributeBuffers,
      index,
      indexFormat: geometry.index ? (geometry.index instanceof Uint32Array ? 'uint32' : 'uint16') : undefined,
    };
  }

  private rewrite(geometry: Geometry, record: GeometryRecord): void {
    const written = new Set<Buffer>();
    for (const [name, attribute] of geometry.attributes) {
      const buffer = record.attributeBuffers.get(name);
      if (!buffer || written.has(buffer)) continue;
      buffer.write(attribute.array);
      written.add(buffer);
    }
    if (geometry.index && record.index) record.index.write(geometry.index);
    record.version = geometry.version;
  }

  private disposeRecord(record: GeometryRecord): void {
    this.disposeRecordBuffers(record);
    this.live.delete(record);
  }

  private disposeRecordBuffers(record: GeometryRecord): void {
    for (const buffer of new Set(record.attributeBuffers.values())) buffer.dispose();
    record.index?.dispose();
  }
}
