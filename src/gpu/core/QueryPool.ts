import { Buffer } from './Buffer';
import { BufferUsage, MapMode } from './constants';

/**
 * Timestamp queries for GPU pass timings. Each frame writes begin/end pairs;
 * results are copied to a mappable buffer and read back asynchronously, so a
 * reading lags a few frames. Only usable when the device has 'timestamp-query'.
 */
export class TimestampQueryPool {
  readonly querySet: GPUQuerySet;
  private readonly resolveBuffer: Buffer;
  private readonly readBuffer: Buffer;
  private readonly labels: string[] = [];
  private next = 0;
  private reading = false;
  /** When the last reading was taken: passes are timed a few times a second, not every frame. */
  private readAt = -Infinity;
  /** Least time between readings, in milliseconds. */
  interval = 100;
  /** Latest pass durations in milliseconds, by label. */
  readonly durations = new Map<string, number>();

  constructor(readonly device: GPUDevice, readonly capacity = 32) {
    if (capacity % 2) throw new Error('TimestampQueryPool capacity must be even');
    this.querySet = device.createQuerySet({ type: 'timestamp', count: capacity });
    this.resolveBuffer = new Buffer(device, { label: 'timestamp-resolve', size: capacity * 8, usage: BufferUsage.QUERY_RESOLVE | BufferUsage.COPY_SRC });
    this.readBuffer = new Buffer(device, { label: 'timestamp-read', size: capacity * 8, usage: BufferUsage.MAP_READ | BufferUsage.COPY_DST });
  }

  /** Reserve a begin/end pair for a pass; returns undefined once full this frame. */
  timestampWrites(label: string): GPURenderPassTimestampWrites | undefined {
    if (this.reading || this.next + 2 > this.capacity) return undefined;
    if (this.next === 0 && performance.now() - this.readAt < this.interval) return undefined;
    const beginningOfPassWriteIndex = this.next;
    this.labels[this.next / 2] = label;
    this.next += 2;
    return { querySet: this.querySet, beginningOfPassWriteIndex, endOfPassWriteIndex: beginningOfPassWriteIndex + 1 };
  }

  /** Record the resolve at the end of the frame's command encoder. */
  resolve(encoder: GPUCommandEncoder): void {
    if (this.next === 0 || this.reading) return;
    encoder.resolveQuerySet(this.querySet, 0, this.next, this.resolveBuffer.handle, 0);
    encoder.copyBufferToBuffer(this.resolveBuffer.handle, 0, this.readBuffer.handle, 0, this.next * 8);
  }

  /** Call after submit: maps the results and updates durations. */
  readBack(): void {
    if (this.next === 0 || this.reading) return;
    const count = this.next;
    const labels = this.labels.slice(0, count / 2);
    this.reading = true;
    this.readAt = performance.now();
    this.readBuffer.handle.mapAsync(MapMode.READ, 0, count * 8).then(() => {
      const times = new BigInt64Array(this.readBuffer.handle.getMappedRange(0, count * 8));
      for (let i = 0; i < labels.length; i++) {
        this.durations.set(labels[i], Number(times[i * 2 + 1] - times[i * 2]) / 1e6);
      }
      this.readBuffer.handle.unmap();
    }).catch(() => { /* device lost or destroyed */ }).finally(() => {
      this.reading = false;
      this.next = 0;
    });
  }

  dispose(): void {
    this.querySet.destroy();
    this.resolveBuffer.dispose();
    this.readBuffer.dispose();
  }
}

/**
 * Occlusion queries: whether any sample of a draw passed the depth test, so
 * a caller can tell whether something drew at all (a window behind a wall did
 * not). A result is 0 for none and non-zero otherwise, not a sample count. Results are read back asynchronously and lag a few frames; while a
 * read is in flight no new queries are issued and the last results stand.
 */
export class OcclusionQueryPool {
  readonly querySet: GPUQuerySet;
  private readonly resolveBuffer: Buffer;
  private readonly readBuffer: Buffer;
  private readonly keys: object[] = [];
  private reading = false;
  private read = false;
  private readonly results = new Map<object, number>();

  constructor(readonly device: GPUDevice, readonly capacity = 64) {
    this.querySet = device.createQuerySet({ type: 'occlusion', count: capacity });
    this.resolveBuffer = new Buffer(device, { label: 'occlusion-resolve', size: capacity * 8, usage: BufferUsage.QUERY_RESOLVE | BufferUsage.COPY_SRC });
    this.readBuffer = new Buffer(device, { label: 'occlusion-read', size: capacity * 8, usage: BufferUsage.MAP_READ | BufferUsage.COPY_DST });
  }

  /** Whether this frame can issue queries (none while the last ones are read). */
  get available(): boolean { return !this.reading; }

  /** Reserve a query for `key` this frame; undefined when full or unavailable. */
  index(key: object): number | undefined {
    if (this.reading || this.keys.length >= this.capacity) return undefined;
    this.keys.push(key);
    return this.keys.length - 1;
  }

  /**
   * `key`'s result in the last frame read back: non-zero when some of it
   * drew, 0 when none did or it was not queried that frame (not drawn),
   * undefined before any frame is read.
   */
  samples(key: object): number | undefined {
    if (!this.read) return undefined;
    return this.results.get(key) ?? 0;
  }

  /** Record the resolve at the end of the frame's command encoder. */
  resolve(encoder: GPUCommandEncoder): void {
    if (this.reading || this.keys.length === 0) return;
    const count = this.keys.length;
    encoder.resolveQuerySet(this.querySet, 0, count, this.resolveBuffer.handle, 0);
    encoder.copyBufferToBuffer(this.resolveBuffer.handle, 0, this.readBuffer.handle, 0, count * 8);
  }

  /** Call after submit: maps the results. A frame that queried nothing reads as nothing drawn. */
  readBack(): void {
    if (this.reading) return;
    const keys = this.keys.splice(0);
    if (!keys.length) {
      this.results.clear();
      this.read = true;
      return;
    }
    this.reading = true;
    this.readBuffer.handle.mapAsync(MapMode.READ, 0, keys.length * 8).then(() => {
      const samples = new BigUint64Array(this.readBuffer.handle.getMappedRange(0, keys.length * 8));
      this.results.clear();
      for (let i = 0; i < keys.length; i++) this.results.set(keys[i], Number(samples[i]));
      this.read = true;
      this.readBuffer.handle.unmap();
    }).catch(() => { /* device lost or destroyed */ }).finally(() => {
      this.reading = false;
    });
  }

  dispose(): void {
    this.querySet.destroy();
    this.resolveBuffer.dispose();
    this.readBuffer.dispose();
  }
}
