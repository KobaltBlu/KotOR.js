import { BufferUsage, RangeAllocator, type InstanceRange } from "@gpu";

/** Bytes of one record: a particle, or half of the emitter header. */
export const PARTICLE_RECORD_BYTES = 96;
/** Records of the emitter header in front of an emitter's particles. */
export const HEADER_RECORDS = 2;
/** Ranges start on multiples of 768 bytes: whole records, and of 256 so a draw can bind one. */
const RANGE_ALIGN = 8;
/** Records the store starts with room for (384 KB). */
const INITIAL_RECORDS = 4096;

/** An emitter's place in the store: its header, then room for `capacity` particles. */
export class ParticleRange implements InstanceRange {
  readonly offset: number;
  readonly size: number;
  /** Record of its first particle. */
  readonly first: number;

  constructor(readonly start: number, readonly capacity: number) {
    this.offset = start * PARTICLE_RECORD_BYTES;
    this.size = recordsFor(capacity) * PARTICLE_RECORD_BYTES;
    this.first = start + HEADER_RECORDS;
  }
}

function recordsFor(capacity: number): number {
  return HEADER_RECORDS + Math.max(1, capacity);
}

/**
 * One buffer for every emitter's header and particles, so all of them step in
 * one dispatch. Growing it replaces the buffer: `onMoved` runs then, and
 * whatever bound the old one must bind the new one. Offsets stay as they are.
 */
export class ParticleStore {
  private held: GPUBuffer | null = null;
  private ranges = new RangeAllocator(0, RANGE_ALIGN);
  /** Records from here on were never given out, and still hold the zeros they were made with. */
  private untouched = 0;

  constructor(private readonly device: GPUDevice, private readonly onMoved: () => void) {}

  /** The buffer; there is one while anything is allocated. */
  get buffer(): GPUBuffer {
    return this.held!;
  }

  /** Room for an emitter of `capacity` particles, all zero (every slot free). */
  allocate(capacity: number): ParticleRange {
    const records = recordsFor(capacity);
    let start = this.ranges.allocate(records);
    if (start < 0) {
      this.grow(records);
      start = this.ranges.allocate(records);
    }
    const range = new ParticleRange(start, capacity);
    if (start < this.untouched) this.device.queue.writeBuffer(this.buffer, range.offset, new Uint8Array(range.size));
    this.untouched = Math.max(this.untouched, start + records);
    return range;
  }

  free(range: ParticleRange): void {
    this.ranges.free(range.start, recordsFor(range.capacity));
  }

  /** Swap a range for a larger one with the same records in it, its particles from `first` on first and those before it after them. */
  enlarge(range: ParticleRange, capacity: number, first = 0): ParticleRange {
    const larger = this.allocate(capacity);
    // A copy cannot read and write one buffer: go by way of another.
    const between = this.device.createBuffer({ label: 'emitter-grow', size: range.size, usage: BufferUsage.COPY_SRC | BufferUsage.COPY_DST });
    const encoder = this.device.createCommandEncoder({ label: 'emitter-grow' });
    encoder.copyBufferToBuffer(this.buffer, range.offset, between, 0, range.size);
    const header = HEADER_RECORDS * PARTICLE_RECORD_BYTES;
    const before = first * PARTICLE_RECORD_BYTES;
    encoder.copyBufferToBuffer(between, 0, this.buffer, larger.offset, header);
    encoder.copyBufferToBuffer(between, header + before, this.buffer, larger.offset + header, range.size - header - before);
    if (before) encoder.copyBufferToBuffer(between, header, this.buffer, larger.offset + range.size - before, before);
    this.device.queue.submit([encoder.finish()]);
    between.destroy();
    this.free(range);
    return larger;
  }

  /** Give the memory back; every range must have been freed. */
  dispose(): void {
    this.held?.destroy();
    this.held = null;
    this.ranges = new RangeAllocator(0, RANGE_ALIGN);
    this.untouched = 0;
  }

  /** A larger buffer with the same records in it, with `records` more free at its end. */
  private grow(records: number): void {
    const { device, held: old } = this;
    const capacity = this.ranges.capacity;
    let next = Math.max(INITIAL_RECORDS, capacity);
    while (next - capacity < records + RANGE_ALIGN) next *= 2;
    this.held = device.createBuffer({
      label: 'emitter-particles',
      size: next * PARTICLE_RECORD_BYTES,
      usage: BufferUsage.STORAGE | BufferUsage.COPY_DST | BufferUsage.COPY_SRC,
    });
    this.ranges.grow(next);
    if (!old) return;
    // Submitted now: records written from here on land after it.
    const encoder = device.createCommandEncoder({ label: 'emitter-store-grow' });
    encoder.copyBufferToBuffer(old, 0, this.held, 0, capacity * PARTICLE_RECORD_BYTES);
    device.queue.submit([encoder.finish()]);
    // A capture may still draw the last frame's emitters from it.
    device.queue.onSubmittedWorkDone().then(() => old.destroy());
    this.onMoved();
  }
}
