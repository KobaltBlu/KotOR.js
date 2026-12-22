/**
 * Shared helpers for the @math vs three.js parity tests: a seeded RNG so runs
 * are reproducible, and tolerant numeric comparison.
 */

/** Mulberry32: small seeded PRNG. */
export function makeRng(seed = 0x9e3779b9): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function range(rng: () => number, min: number, max: number): number {
  return min + (max - min) * rng();
}

export const EPS = 1e-9;

function close(a: number, b: number, eps: number): boolean {
  if (Number.isNaN(a) && Number.isNaN(b)) return true;
  if (a === b) return true; // handles +/-Infinity
  return Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
}

/** Assert two numeric sequences match element-wise within a relative tolerance. */
export function expectClose(
  actual: ArrayLike<number> | number,
  expected: ArrayLike<number> | number,
  eps = EPS,
  label = '',
): void {
  const a = typeof actual === 'number' ? [actual] : Array.from(actual);
  const e = typeof expected === 'number' ? [expected] : Array.from(expected);
  if (a.length !== e.length) {
    throw new Error(`${label} length mismatch: ${a.length} vs ${e.length}`);
  }
  for (let i = 0; i < a.length; i++) {
    if (!close(a[i], e[i], eps)) {
      throw new Error(`${label} [${i}] ${a[i]} != ${e[i]}\nactual:   ${a.join(', ')}\nexpected: ${e.join(', ')}`);
    }
  }
}

export const vec3 = (v: { x: number; y: number; z: number }): number[] => [v.x, v.y, v.z];
export const vec4 = (v: { x: number; y: number; z: number; w: number }): number[] => [v.x, v.y, v.z, v.w];
