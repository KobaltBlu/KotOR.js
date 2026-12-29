import type { Matrix4, Sphere } from '@math';
import { Buffer } from '../core/Buffer';
import { BufferUsage } from '../core/constants';
import { createObjectDataLayout } from './standardLayouts';

const LAYOUT = createObjectDataLayout();
/** Bytes per ObjectData element. */
export const OBJECT_DATA_STRIDE = LAYOUT.size;
const STRIDE_F32 = OBJECT_DATA_STRIDE / 4;
const OFFSET_MODEL = LAYOUT.get('model').offset / 4;
const OFFSET_NORMAL = LAYOUT.get('normal').offset / 4;
const OFFSET_BOUNDS = LAYOUT.get('bounds').offset / 4;
const OFFSET_MATERIAL = LAYOUT.get('materialIndex').offset / 4;
const OFFSET_FLAGS = LAYOUT.get('flags').offset / 4;
const OFFSET_LIGHTS = LAYOUT.get('lights0').offset / 4;

/**
 * The per-object storage array (bind group 0, binding 1). Draws index it with
 * firstInstance. Static objects occupy a persistent prefix written only when
 * the static set changes; dynamic objects are rewritten each frame after it.
 *
 * `generation` increments whenever the GPU buffer is reallocated; anything
 * holding a bind group over it (frame bind group, render bundles) must be
 * rebuilt then.
 */
export class ObjectDataBuffer {
  buffer: Buffer;
  capacity: number;
  generation = 0;
  private f32: Float32Array;
  private u32: Uint32Array;

  constructor(readonly device: GPUDevice, initialCapacity = 1024) {
    this.capacity = Math.max(1, initialCapacity);
    this.buffer = this.createBuffer(this.capacity);
    this.f32 = new Float32Array(this.capacity * STRIDE_F32);
    this.u32 = new Uint32Array(this.f32.buffer);
  }

  /** Grow (power of two) to hold `count` objects. Returns true if the GPU buffer was replaced. */
  ensureCapacity(count: number): boolean {
    if (count <= this.capacity) return false;
    let capacity = this.capacity;
    while (capacity < count) capacity *= 2;
    const f32 = new Float32Array(capacity * STRIDE_F32);
    f32.set(this.f32);
    this.f32 = f32;
    this.u32 = new Uint32Array(f32.buffer);
    this.buffer.dispose();
    this.buffer = this.createBuffer(capacity);
    this.capacity = capacity;
    this.generation++;
    return true;
  }

  /** Write one object into the CPU staging copy. */
  write(index: number, matrixWorld: Matrix4, bounds: Sphere, materialIndex: number, flags = 0, lights0 = 0, lights1 = 0): void {
    const base = index * STRIDE_F32;
    const f = this.f32;
    const m = matrixWorld.elements;
    const o = base + OFFSET_MODEL;
    f[o] = m[0]; f[o + 1] = m[1]; f[o + 2] = m[2]; f[o + 3] = m[3];
    f[o + 4] = m[4]; f[o + 5] = m[5]; f[o + 6] = m[6]; f[o + 7] = m[7];
    f[o + 8] = m[8]; f[o + 9] = m[9]; f[o + 10] = m[10]; f[o + 11] = m[11];
    f[o + 12] = m[12]; f[o + 13] = m[13]; f[o + 14] = m[14]; f[o + 15] = m[15];
    writeNormalMatrix(m, f, base + OFFSET_NORMAL);
    f[base + OFFSET_BOUNDS] = bounds.center.x;
    f[base + OFFSET_BOUNDS + 1] = bounds.center.y;
    f[base + OFFSET_BOUNDS + 2] = bounds.center.z;
    f[base + OFFSET_BOUNDS + 3] = bounds.radius;
    this.u32[base + OFFSET_MATERIAL] = materialIndex;
    this.u32[base + OFFSET_FLAGS] = flags;
    this.u32[base + OFFSET_LIGHTS] = lights0;
    this.u32[base + OFFSET_LIGHTS + 1] = lights1;
  }

  /** Restage what an object that has not moved may still change: its material and lights. */
  writeDraw(index: number, materialIndex: number, lights0: number, lights1: number): boolean {
    const base = index * STRIDE_F32;
    const u = this.u32;
    if (u[base + OFFSET_MATERIAL] === materialIndex && u[base + OFFSET_LIGHTS] === lights0 && u[base + OFFSET_LIGHTS + 1] === lights1) return false;
    u[base + OFFSET_MATERIAL] = materialIndex;
    u[base + OFFSET_LIGHTS] = lights0;
    u[base + OFFSET_LIGHTS + 1] = lights1;
    return true;
  }

  /** Upload objects [start, start + count) to the GPU. */
  upload(start: number, count: number): void {
    if (count <= 0) return;
    this.device.queue.writeBuffer(this.buffer.handle, start * OBJECT_DATA_STRIDE, this.f32.buffer, start * OBJECT_DATA_STRIDE, count * OBJECT_DATA_STRIDE);
  }

  /** Read back a staged element (tests / debugging). */
  readStaged(index: number): { model: number[]; normal: number[]; bounds: number[]; materialIndex: number; flags: number } {
    const base = index * STRIDE_F32;
    return {
      model: Array.from(this.f32.subarray(base + OFFSET_MODEL, base + OFFSET_MODEL + 16)),
      normal: Array.from(this.f32.subarray(base + OFFSET_NORMAL, base + OFFSET_NORMAL + 16)),
      bounds: Array.from(this.f32.subarray(base + OFFSET_BOUNDS, base + OFFSET_BOUNDS + 4)),
      materialIndex: this.u32[base + OFFSET_MATERIAL],
      flags: this.u32[base + OFFSET_FLAGS],
    };
  }

  dispose(): void {
    this.buffer.dispose();
  }

  private createBuffer(capacity: number): Buffer {
    return new Buffer(this.device, { label: 'object-data', size: capacity * OBJECT_DATA_STRIDE, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
  }
}

/** Inverse-transpose of the upper 3x3 of `m`, written as a mat4 (column-major) at `out[o]`. */
export function writeNormalMatrix(m: ArrayLike<number>, out: Float32Array, o: number): void {
  const a00 = m[0], a01 = m[1], a02 = m[2];
  const a10 = m[4], a11 = m[5], a12 = m[6];
  const a20 = m[8], a21 = m[9], a22 = m[10];
  const b01 = a22 * a11 - a12 * a21;
  const b11 = -a22 * a10 + a12 * a20;
  const b21 = a21 * a10 - a11 * a20;
  let det = a00 * b01 + a01 * b11 + a02 * b21;
  det = det === 0 ? 0 : 1 / det;
  // inverse(M3), written transposed into the mat4's upper 3x3.
  out[o + 0] = b01 * det;
  out[o + 1] = b11 * det;
  out[o + 2] = b21 * det;
  out[o + 3] = 0;
  out[o + 4] = (-a22 * a01 + a02 * a21) * det;
  out[o + 5] = (a22 * a00 - a02 * a20) * det;
  out[o + 6] = (-a21 * a00 + a01 * a20) * det;
  out[o + 7] = 0;
  out[o + 8] = (a12 * a01 - a02 * a11) * det;
  out[o + 9] = (-a12 * a00 + a02 * a10) * det;
  out[o + 10] = (a11 * a00 - a01 * a10) * det;
  out[o + 11] = 0;
  out[o + 12] = 0;
  out[o + 13] = 0;
  out[o + 14] = 0;
  out[o + 15] = 1;
}
