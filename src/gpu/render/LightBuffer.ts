import { Buffer } from '../core/Buffer';
import { BufferUsage } from '../core/constants';

/** Floats per light: position xyz + quadratic attenuation, colour rgb + ambient-only flag. */
export const LIGHT_FLOATS = 8;
/** Light indices per light record when a record holds a light list. */
const LIST_WORDS = LIGHT_FLOATS;

/**
 * The frame's point lights (bind group 0, binding 3), rebuilt by the app each
 * frame: `begin`, then `push` each light and keep the returned index for the
 * meshes it lights (Mesh.lights). Shaders read `lights[i]` and attenuate
 * with 1 / (1 + quadratic * d²).
 *
 * Light lists (the lights an object or a scene set shades with, any number)
 * follow the lights in the same buffer: the renderer calls `beginLists` once
 * the lights are staged, then `pushList` for each list, which returns the
 * word offset the shaders read the indices from (eight per light record,
 * as float values).
 *
 * `generation` bumps when the GPU buffer is reallocated.
 */
export class LightBuffer {
  buffer: Buffer;
  capacity = 0;
  count = 0;
  generation = 0;
  private data = new Float32Array(0);
  /** Records the lists take, after the lights. */
  private listRecords = 0;
  /** Words written into the list records. */
  private listWords = 0;
  private readonly listOffsets = new Map<readonly number[], number>();

  /** The staged lights, LIGHT_FLOATS each, `count` of them (then their lists). */
  get records(): Float32Array { return this.data; }

  constructor(readonly device: GPUDevice, initialCapacity = 64) {
    this.buffer = this.allocate(initialCapacity);
  }

  begin(): void {
    this.count = 0;
    this.beginLists();
  }

  /** Add a light; returns its index. */
  push(x: number, y: number, z: number, quadratic: number, r: number, g: number, b: number, ambientOnly = false): number {
    if (this.listRecords) this.beginLists();
    if (this.count >= this.capacity) this.grow(this.count + 1);
    const o = this.count * LIGHT_FLOATS;
    const d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = quadratic;
    d[o + 4] = r; d[o + 5] = g; d[o + 6] = b; d[o + 7] = ambientOnly ? 1 : 0;
    return this.count++;
  }

  /** Drop the light lists (lights stay); lists then start after the last light. */
  beginLists(): void {
    this.listRecords = 0;
    this.listWords = 0;
    this.listOffsets.clear();
  }

  /**
   * Store a light list after the lights and return [word offset, count] for
   * ObjectData lights0 / lights1 (or a frame light set). The same array
   * object is stored once per frame. Empty lists are [0, 0].
   */
  pushList(lights: readonly number[] | null | undefined, max = Number.POSITIVE_INFINITY): [number, number] {
    const count = Math.min(lights?.length ?? 0, max);
    if (!count) return [0, 0];
    const known = max === Number.POSITIVE_INFINITY ? this.listOffsets.get(lights!) : undefined;
    if (known !== undefined) return [known, count];
    const first = this.count * LIST_WORDS + this.listWords;
    const records = Math.ceil((this.listWords + count) / LIST_WORDS);
    if (this.count + records > this.capacity) this.grow(this.count + records);
    // Stored as float values (exact below 2^24), so shaders read them without bit casts.
    const d = this.data;
    for (let i = 0; i < count; i++) d[first + i] = lights![i];
    this.listWords += count;
    this.listRecords = records;
    if (max === Number.POSITIVE_INFINITY) this.listOffsets.set(lights!, first);
    return [first, count];
  }

  /** {@link pushList} for a whole list that isn't empty: its word offset, without a pair to hold it. */
  listOffset(lights: readonly number[]): number {
    return this.listOffsets.get(lights) ?? this.pushList(lights)[0];
  }

  /** Read a staged light back (tests, debugging). */
  read(index: number): number[] {
    return Array.from(this.data.subarray(index * LIGHT_FLOATS, (index + 1) * LIGHT_FLOATS));
  }

  /** Read a stored light list back (tests, debugging). */
  readList(offset: number, count: number): number[] {
    return Array.from(this.data.subarray(offset, offset + count));
  }

  upload(): void {
    const records = this.count + this.listRecords;
    if (records === 0) return;
    this.device.queue.writeBuffer(this.buffer.handle, 0, this.data.buffer, 0, records * LIGHT_FLOATS * 4);
  }

  dispose(): void {
    this.buffer.dispose();
  }

  private grow(count: number): void {
    let capacity = Math.max(64, this.capacity);
    while (capacity < count) capacity *= 2;
    this.buffer.dispose();
    this.buffer = this.allocate(capacity);
  }

  private allocate(capacity: number): Buffer {
    const data = new Float32Array(capacity * LIGHT_FLOATS);
    data.set(this.data.subarray(0, Math.min(this.data.length, data.length)));
    this.data = data;
    this.capacity = capacity;
    this.generation++;
    return new Buffer(this.device, { label: 'lights', size: capacity * LIGHT_FLOATS * 4, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
  }
}
