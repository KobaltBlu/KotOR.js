import { Buffer } from '../core/Buffer';
import { BufferUsage } from '../core/constants';

/** Floats per light: position xyz + quadratic attenuation, colour rgb + ambient-only flag. */
export const LIGHT_FLOATS = 8;
/** Lights an object can reference (ObjectData lights0 / lights1). */
export const MAX_OBJECT_LIGHTS = 3;

/**
 * The frame's point lights (bind group 0, binding 3), rebuilt by the app each
 * frame: `begin`, then `push` each light and keep the returned index for the
 * meshes it lights (Mesh.lights). Shaders read `lights[i]` and attenuate
 * with 1 / (1 + quadratic * d²).
 *
 * `generation` bumps when the GPU buffer is reallocated.
 */
export class LightBuffer {
  buffer: Buffer;
  capacity = 0;
  count = 0;
  generation = 0;
  private data = new Float32Array(0);

  constructor(readonly device: GPUDevice, initialCapacity = 64) {
    this.buffer = this.allocate(initialCapacity);
  }

  begin(): void {
    this.count = 0;
  }

  /** Add a light; returns its index. */
  push(x: number, y: number, z: number, quadratic: number, r: number, g: number, b: number, ambientOnly = false): number {
    if (this.count >= this.capacity) this.grow(this.count + 1);
    const o = this.count * LIGHT_FLOATS;
    const d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = quadratic;
    d[o + 4] = r; d[o + 5] = g; d[o + 6] = b; d[o + 7] = ambientOnly ? 1 : 0;
    return this.count++;
  }

  /** Read a staged light back (tests, debugging). */
  read(index: number): number[] {
    return Array.from(this.data.subarray(index * LIGHT_FLOATS, (index + 1) * LIGHT_FLOATS));
  }

  upload(): void {
    if (this.count === 0) return;
    this.device.queue.writeBuffer(this.buffer.handle, 0, this.data.buffer, 0, this.count * LIGHT_FLOATS * 4);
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

/** Pack up to three light indices for ObjectData: lights0 = i0 | i1 << 16, lights1 = i2 | count << 16. */
export function packObjectLights(lights: readonly number[] | null | undefined): [number, number] {
  const count = Math.min(lights?.length ?? 0, MAX_OBJECT_LIGHTS);
  if (!count) return [0, 0];
  const at = (i: number) => (i < count ? lights![i] & 0xffff : 0);
  return [(at(0) | (at(1) << 16)) >>> 0, (at(2) | (count << 16)) >>> 0];
}
