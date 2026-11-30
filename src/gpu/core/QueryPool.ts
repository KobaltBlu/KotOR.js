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
