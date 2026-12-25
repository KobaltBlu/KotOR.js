import type { SkinInput } from './GpuSkinner';
import { Buffer } from '../core/Buffer';
import { BufferUsage } from '../core/constants';
import type { Geometry, GeometryAttribute, VertexArray } from '../scene/Geometry';
import { RangeAllocator } from './RangeAllocator';

/** A pooled GPU buffer; `buffer` is replaced when the pool grows. */
export interface PooledBuffer {
  buffer: Buffer;
  /** Vertex stride in bytes (vertex pools only). */
  stride?: number;
}

/** Where one Geometry lives inside the pools. */
export interface GeometryRecord {
  revision: number;
  version: number;
  /** Stream buffer feeding each attribute (interleaved attributes share one). */
  attributeBuffers: Map<string, PooledBuffer>;
  /** First vertex of this geometry in its vertex pool (draw baseVertex / firstVertex). */
  baseVertex: number;
  vertexCount: number;
  index: PooledBuffer | null;
  indexFormat: GPUIndexFormat | undefined;
  /** First index of this geometry in its index pool. */
  firstIndex: number;
  indexCount: number;
  /** The skinning pass's view of the streams (kept by GpuSkinner). */
  skinInput?: SkinInput;
}

interface Stream {
  array: VertexArray;
  stride: number;
  attributes: [string, GeometryAttribute][];
}

interface VertexPool extends PooledBuffer {
  key: string;
  stride: number;
}

interface VertexPoolSet {
  key: string;
  streams: VertexPool[];
  allocator: RangeAllocator;
}

interface IndexPool extends PooledBuffer {
  format: GPUIndexFormat;
  bytes: number;
  allocator: RangeAllocator;
}

export interface GeometryAllocation {
  readonly pool: GeometryPool;
  record: GeometryRecord;
  set: VertexPoolSet;
  indexPool: IndexPool | null;
  /** The geometry's streams, as of the record's revision. */
  streams: Stream[];
}

const FORMAT_BYTES: Record<string, number> = { float32: 4, float32x2: 8, float32x3: 12, float32x4: 16, uint32: 4, sint32: 4, unorm8x4: 4, uint8x4: 4, uint16x2: 4, uint16x4: 8, float16x2: 4, float16x4: 8 };

/**
 * Geometry suballocated from shared buffers: one set of stream buffers per
 * vertex layout (all geometries with the same streams share them, addressed
 * by baseVertex) and one index buffer per index format. Draws of the same
 * layout bind the same vertex buffers, and render bundles and indirect draws
 * reference ranges instead of per-mesh buffers.
 *
 * Growing a pool copies it into a buffer twice the size and bumps
 * `generation`; bundles recorded against the old buffers must be re-recorded.
 */
export class GeometryPool {
  generation = 0;
  private readonly sets = new Map<string, VertexPoolSet>();
  private readonly indexPools = new Map<GPUIndexFormat, IndexPool>();
  private readonly allocations = new WeakMap<Geometry, GeometryAllocation>();
  private readonly finalizer = new FinalizationRegistry<GeometryAllocation>((allocation) => this.freeAllocation(allocation));
  private pendingCopies: GPUCommandEncoder | null = null;

  constructor(readonly device: GPUDevice, readonly initialVertices = 1 << 16, readonly initialIndices = 1 << 18) {}

  get(geometry: Geometry): GeometryRecord {
    let existing = geometry.allocation ?? undefined;
    if (existing === undefined || existing.pool !== this) {
      existing = this.allocations.get(geometry);
      if (existing) geometry.allocation = existing;
    }
    if (existing && existing.record.revision === geometry.revision) {
      if (existing.record.version !== geometry.version) this.writeData(geometry, existing);
      return existing.record;
    }
    if (existing) {
      this.finalizer.unregister(existing);
      this.freeAllocation(existing);
    }
    const allocation = this.allocate(geometry);
    this.allocations.set(geometry, allocation);
    geometry.allocation = allocation;
    this.finalizer.register(geometry, allocation, allocation);
    this.writeData(geometry, allocation);
    return allocation.record;
  }

  /** Release a geometry's ranges now instead of waiting for garbage collection. */
  delete(geometry: Geometry): void {
    const allocation = this.allocations.get(geometry);
    if (!allocation) return;
    this.finalizer.unregister(allocation);
    this.freeAllocation(allocation);
    this.allocations.delete(geometry);
    if (geometry.allocation === allocation) geometry.allocation = null;
  }

  /** Pool sizes (debugging / stats). */
  info(): { vertexPools: { key: string; capacity: number; free: number }[]; indexPools: { format: string; capacity: number; free: number }[] } {
    return {
      vertexPools: [...this.sets.values()].map((s) => ({ key: s.key, capacity: s.allocator.capacity, free: s.allocator.freeUnits })),
      indexPools: [...this.indexPools.values()].map((p) => ({ format: p.format, capacity: p.allocator.capacity, free: p.allocator.freeUnits })),
    };
  }

  dispose(): void {
    for (const set of this.sets.values()) for (const stream of set.streams) stream.buffer.dispose();
    for (const pool of this.indexPools.values()) pool.buffer.dispose();
    this.sets.clear();
    this.indexPools.clear();
  }

  private allocate(geometry: Geometry): GeometryAllocation {
    const streams = groupStreams(geometry);
    const vertexCount = streams.length ? Math.min(...streams.map((s) => Math.floor(s.array.byteLength / s.stride))) : 0;
    const key = streams.map(streamKey).join(';');
    const set = this.vertexSet(key, streams);
    let baseVertex = set.allocator.allocate(vertexCount);
    if (baseVertex < 0) {
      this.growVertexSet(set, vertexCount);
      baseVertex = set.allocator.allocate(vertexCount);
    }

    const attributeBuffers = new Map<string, PooledBuffer>();
    streams.forEach((stream, i) => { for (const [name] of stream.attributes) attributeBuffers.set(name, set.streams[i]); });

    let indexPool: IndexPool | null = null;
    let firstIndex = 0;
    const indexCount = geometry.index?.length ?? 0;
    if (geometry.index) {
      indexPool = this.indexPool(geometry.index instanceof Uint32Array ? 'uint32' : 'uint16');
      firstIndex = indexPool.allocator.allocate(indexCount);
      if (firstIndex < 0) {
        this.growIndexPool(indexPool, indexCount);
        firstIndex = indexPool.allocator.allocate(indexCount);
      }
    }

    const record: GeometryRecord = {
      revision: geometry.revision,
      version: -1,
      attributeBuffers,
      baseVertex,
      vertexCount,
      index: indexPool,
      indexFormat: indexPool?.format,
      firstIndex,
      indexCount,
    };
    return { pool: this, record, set, indexPool, streams };
  }

  private writeData(geometry: Geometry, allocation: GeometryAllocation): void {
    const { record, set, indexPool, streams } = allocation;
    this.flushCopies();
    const queue = this.device.queue;
    // Arrays changed one at a time since the last upload: the rest stand as they are.
    const single = record.version >= geometry.wholeVersion ? geometry.arrayVersions : null;
    streams.forEach((stream, i) => {
      if (single && !((single.get(stream.array) ?? -1) > record.version)) return;
      const pool = set.streams[i];
      const bytes = Math.min(stream.array.byteLength, record.vertexCount * pool.stride);
      writePadded(queue, pool.buffer.handle, record.baseVertex * pool.stride, stream.array, bytes);
    });
    if (!single && geometry.index && indexPool) {
      writePadded(queue, indexPool.buffer.handle, record.firstIndex * indexPool.bytes, geometry.index, geometry.index.byteLength);
    }
    record.version = geometry.version;
  }

  private freeAllocation(allocation: GeometryAllocation): void {
    const { record, set, indexPool } = allocation;
    if (record.vertexCount > 0) set.allocator.free(record.baseVertex, record.vertexCount);
    if (indexPool && record.indexCount > 0) indexPool.allocator.free(record.firstIndex, record.indexCount);
    record.vertexCount = 0;
    record.indexCount = 0;
  }

  private vertexSet(key: string, streams: Stream[]): VertexPoolSet {
    let set = this.sets.get(key);
    if (set) return set;
    const capacity = this.initialVertices;
    set = {
      key,
      streams: streams.map((stream) => ({ key: streamKey(stream), stride: stream.stride, buffer: this.createVertexBuffer(key, capacity * stream.stride) })),
      allocator: new RangeAllocator(capacity),
    };
    this.sets.set(key, set);
    return set;
  }

  private indexPool(format: GPUIndexFormat): IndexPool {
    let pool = this.indexPools.get(format);
    if (pool) return pool;
    const bytes = format === 'uint32' ? 4 : 2;
    const capacity = this.initialIndices;
    pool = {
      format,
      bytes,
      // uint16 ranges start on 4-byte boundaries so writeBuffer offsets stay aligned.
      allocator: new RangeAllocator(capacity, format === 'uint16' ? 2 : 1),
      buffer: this.createIndexBuffer(format, capacity * bytes),
    };
    this.indexPools.set(format, pool);
    return pool;
  }

  private growVertexSet(set: VertexPoolSet, needed: number): void {
    let capacity = set.allocator.capacity;
    while (capacity - set.allocator.capacity < needed) capacity *= 2;
    const encoder = this.copyEncoder();
    for (const stream of set.streams) {
      const next = this.createVertexBuffer(set.key, capacity * stream.stride);
      encoder.copyBufferToBuffer(stream.buffer.handle, 0, next.handle, 0, set.allocator.capacity * stream.stride);
      this.retire(stream.buffer);
      stream.buffer = next;
    }
    set.allocator.grow(capacity);
    this.generation++;
  }

  private growIndexPool(pool: IndexPool, needed: number): void {
    let capacity = pool.allocator.capacity;
    while (capacity - pool.allocator.capacity < needed + pool.allocator.alignment) capacity *= 2;
    const encoder = this.copyEncoder();
    const next = this.createIndexBuffer(pool.format, capacity * pool.bytes);
    encoder.copyBufferToBuffer(pool.buffer.handle, 0, next.handle, 0, pool.allocator.capacity * pool.bytes);
    this.retire(pool.buffer);
    pool.buffer = next;
    pool.allocator.grow(capacity);
    this.generation++;
  }

  /**
   * Growth copies must run before writes into the new buffer. Copies are
   * recorded into one encoder submitted before the next queue write.
   */
  private copyEncoder(): GPUCommandEncoder {
    return this.pendingCopies ??= this.device.createCommandEncoder({ label: 'geometry-pool-grow' });
  }

  private readonly retired: Buffer[] = [];

  private retire(buffer: Buffer): void {
    this.retired.push(buffer);
  }

  private flushCopies(): void {
    if (!this.pendingCopies) return;
    this.device.queue.submit([this.pendingCopies.finish()]);
    this.pendingCopies = null;
    for (const buffer of this.retired) buffer.dispose();
    this.retired.length = 0;
  }

  private createVertexBuffer(key: string, size: number): Buffer {
    return new Buffer(this.device, { label: `vertex-pool:${key}`, size, usage: BufferUsage.VERTEX | BufferUsage.STORAGE | BufferUsage.COPY_DST | BufferUsage.COPY_SRC });
  }

  private createIndexBuffer(format: GPUIndexFormat, size: number): Buffer {
    return new Buffer(this.device, { label: `index-pool:${format}`, size, usage: BufferUsage.INDEX | BufferUsage.COPY_DST | BufferUsage.COPY_SRC });
  }
}

/** Attributes grouped by the array that holds them (one stream per array). */
function groupStreams(geometry: Geometry): Stream[] {
  const byArray = new Map<VertexArray, Stream>();
  for (const entry of geometry.attributes) {
    const attribute = entry[1];
    let stream = byArray.get(attribute.array);
    if (!stream) {
      const stride = attribute.stride ?? (attribute.format ? FORMAT_BYTES[attribute.format] : undefined) ?? attribute.itemSize * attribute.array.BYTES_PER_ELEMENT;
      byArray.set(attribute.array, stream = { array: attribute.array, stride, attributes: [] });
    }
    stream.attributes.push(entry);
  }
  return [...byArray.values()].sort((a, b) => (a.attributes[0][0] < b.attributes[0][0] ? -1 : 1));
}

function streamKey(stream: Stream): string {
  return stream.attributes.map(([name, a]) => `${name}:${a.format ?? a.itemSize}:${a.offset ?? 0}`).join(',') + `@${stream.stride}`;
}

function writePadded(queue: GPUQueue, buffer: GPUBuffer, offset: number, data: ArrayBufferView, bytes: number): void {
  if (bytes <= 0) return;
  if (bytes % 4 === 0) {
    queue.writeBuffer(buffer, offset, data.buffer as ArrayBuffer, data.byteOffset, bytes);
    return;
  }
  const padded = new Uint8Array(Math.ceil(bytes / 4) * 4);
  padded.set(new Uint8Array(data.buffer, data.byteOffset, bytes));
  queue.writeBuffer(buffer, offset, padded);
}
