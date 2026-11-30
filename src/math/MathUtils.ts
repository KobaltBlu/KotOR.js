/**
 * Scalar math helpers. API-compatible with three.js `MathUtils` so engine code
 * can switch imports without behavioural changes.
 *
 * Portions adapted from three.js (MIT License, Copyright 2010-2025 three.js authors).
 */

const _lut: string[] = [];
for (let i = 0; i < 256; i++) {
  _lut[i] = (i < 16 ? '0' : '') + i.toString(16);
}

let _seed = 1234567;

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function generateUUID(): string {
  const d0 = (Math.random() * 0xffffffff) | 0;
  const d1 = (Math.random() * 0xffffffff) | 0;
  const d2 = (Math.random() * 0xffffffff) | 0;
  const d3 = (Math.random() * 0xffffffff) | 0;
  const uuid =
    _lut[d0 & 0xff] + _lut[(d0 >> 8) & 0xff] + _lut[(d0 >> 16) & 0xff] + _lut[(d0 >> 24) & 0xff] + '-' +
    _lut[d1 & 0xff] + _lut[(d1 >> 8) & 0xff] + '-' + _lut[((d1 >> 16) & 0x0f) | 0x40] + _lut[(d1 >> 24) & 0xff] + '-' +
    _lut[(d2 & 0x3f) | 0x80] + _lut[(d2 >> 8) & 0xff] + '-' + _lut[(d2 >> 16) & 0xff] + _lut[(d2 >> 24) & 0xff] +
    _lut[d3 & 0xff] + _lut[(d3 >> 8) & 0xff] + _lut[(d3 >> 16) & 0xff] + _lut[(d3 >> 24) & 0xff];
  return uuid.toLowerCase();
}

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function euclideanModulo(n: number, m: number): number {
  return ((n % m) + m) % m;
}

export function mapLinear(x: number, a1: number, a2: number, b1: number, b2: number): number {
  return b1 + ((x - a1) * (b2 - b1)) / (a2 - a1);
}

export function inverseLerp(x: number, y: number, value: number): number {
  return x !== y ? (value - x) / (y - x) : 0;
}

export function lerp(x: number, y: number, t: number): number {
  return (1 - t) * x + t * y;
}

export function damp(x: number, y: number, lambda: number, dt: number): number {
  return lerp(x, y, 1 - Math.exp(-lambda * dt));
}

export function pingpong(x: number, length = 1): number {
  return length - Math.abs(euclideanModulo(x, length * 2) - length);
}

export function smoothstep(x: number, min: number, max: number): number {
  if (x <= min) return 0;
  if (x >= max) return 1;
  x = (x - min) / (max - min);
  return x * x * (3 - 2 * x);
}

export function smootherstep(x: number, min: number, max: number): number {
  if (x <= min) return 0;
  if (x >= max) return 1;
  x = (x - min) / (max - min);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

export function randInt(low: number, high: number): number {
  return low + Math.floor(Math.random() * (high - low + 1));
}

export function randFloat(low: number, high: number): number {
  return low + Math.random() * (high - low);
}

export function randFloatSpread(range: number): number {
  return range * (0.5 - Math.random());
}

export function seededRandom(s?: number): number {
  if (s !== undefined) _seed = s;
  let t = (_seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function degToRad(degrees: number): number {
  return degrees * DEG2RAD;
}

export function radToDeg(radians: number): number {
  return radians * RAD2DEG;
}

export function isPowerOfTwo(value: number): boolean {
  return value > 0 && Number.isInteger(value) && 2 ** Math.round(Math.log2(value)) === value;
}

export function ceilPowerOfTwo(value: number): number {
  return Math.pow(2, Math.ceil(Math.log(value) / Math.LN2));
}

export function floorPowerOfTwo(value: number): number {
  return Math.pow(2, Math.floor(Math.log(value) / Math.LN2));
}

export interface QuaternionSettable {
  set(x: number, y: number, z: number, w: number): unknown;
}

export function setQuaternionFromProperEuler(
  q: QuaternionSettable, a: number, b: number, c: number,
  order: 'XYX' | 'XZX' | 'YXY' | 'YZY' | 'ZXZ' | 'ZYZ',
): void {
  const c2 = Math.cos(b / 2);
  const s2 = Math.sin(b / 2);
  const c13 = Math.cos((a + c) / 2);
  const s13 = Math.sin((a + c) / 2);
  const c1_3 = Math.cos((a - c) / 2);
  const s1_3 = Math.sin((a - c) / 2);
  const c3_1 = Math.cos((c - a) / 2);
  const s3_1 = Math.sin((c - a) / 2);
  switch (order) {
    case 'XYX': q.set(c2 * s13, s2 * c1_3, s2 * s1_3, c2 * c13); break;
    case 'YZY': q.set(s2 * s1_3, c2 * s13, s2 * c1_3, c2 * c13); break;
    case 'ZXZ': q.set(s2 * c1_3, s2 * s1_3, c2 * s13, c2 * c13); break;
    case 'XZX': q.set(c2 * s13, s2 * s3_1, s2 * c3_1, c2 * c13); break;
    case 'YXY': q.set(s2 * c3_1, c2 * s13, s2 * s3_1, c2 * c13); break;
    case 'ZYZ': q.set(s2 * s3_1, s2 * c3_1, c2 * s13, c2 * c13); break;
    default:
      console.warn('MathUtils: .setQuaternionFromProperEuler() encountered an unknown order: ' + order);
  }
}

export type TypedArray =
  | Float32Array | Float64Array | Uint32Array | Uint16Array | Uint8Array
  | Uint8ClampedArray | Int32Array | Int16Array | Int8Array;

export function denormalize(value: number, array: TypedArray): number {
  switch (array.constructor) {
    case Float32Array: return value;
    case Uint32Array: return value / 4294967295.0;
    case Uint16Array: return value / 65535.0;
    case Uint8Array:
    case Uint8ClampedArray: return value / 255.0;
    case Int32Array: return Math.max(value / 2147483647.0, -1.0);
    case Int16Array: return Math.max(value / 32767.0, -1.0);
    case Int8Array: return Math.max(value / 127.0, -1.0);
    default: throw new Error('MathUtils: Invalid component type.');
  }
}

export function normalize(value: number, array: TypedArray): number {
  switch (array.constructor) {
    case Float32Array: return value;
    case Uint32Array: return Math.round(value * 4294967295.0);
    case Uint16Array: return Math.round(value * 65535.0);
    case Uint8Array:
    case Uint8ClampedArray: return Math.round(value * 255.0);
    case Int32Array: return Math.round(value * 2147483647.0);
    case Int16Array: return Math.round(value * 32767.0);
    case Int8Array: return Math.round(value * 127.0);
    default: throw new Error('MathUtils: Invalid component type.');
  }
}

export const MathUtils = {
  DEG2RAD,
  RAD2DEG,
  generateUUID,
  clamp,
  euclideanModulo,
  mapLinear,
  inverseLerp,
  lerp,
  damp,
  pingpong,
  smoothstep,
  smootherstep,
  randInt,
  randFloat,
  randFloatSpread,
  seededRandom,
  degToRad,
  radToDeg,
  isPowerOfTwo,
  ceilPowerOfTwo,
  floorPowerOfTwo,
  setQuaternionFromProperEuler,
  normalize,
  denormalize,
};
