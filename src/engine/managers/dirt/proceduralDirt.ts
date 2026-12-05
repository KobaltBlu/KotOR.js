import type { IAreaDirtLayer } from "@core/interface/area/IAreaDirtProperties";

/** Scene dirt texture resrefs for dirt slots 0..2 (MDL dirtTexture 1..3). */
export const DIRT_TEXTURE_NAMES = ['dirtytex', 'dirtytex2', 'dirtytex3'] as const;

/** Largest dirt volume edge generated (size³ RGBA texels). */
export const DIRT_MAX_SIZE = 128;

/** An MDL node's dirtTexture (1-based) as a dirt slot 0..2. */
export function dirtSlot(dirtTexture: number | undefined): number {
  return Math.max(0, Math.min(2, ((dirtTexture ?? 1) | 0) - 1));
}

/** A cubic RGBA8 dirt volume, x fastest, then y, then z. */
export interface DirtVolume {
  size: number;
  data: Uint8Array;
  /** Dirt is added to the diffuse colour; otherwise it is subtracted. */
  add: boolean;
}

/** A C-style rand(): 0..32767. */
type Rand = () => number;

const toRand = (random: () => number): Rand => () => (random() * 32768) | 0;

/**
 * Fill a size³ RGBA volume from an ARE dirt layer. DirtyFunc 1 sums three
 * perlin planes (one per axis pair); otherwise each texel is random. Each
 * channel is that value modulo the channel's ARGB maximum (a zero maximum
 * leaves the channel at zero). The stored formula (1 after the load swap)
 * makes the dirt add to the diffuse colour instead of subtracting from it.
 * Null when the layer has no size.
 */
export function generateDirtVolume(layer: IAreaDirtLayer, random: () => number = Math.random): DirtVolume | null {
  if (!layer || (layer.size | 0) <= 0) return null;
  const rand = toRand(random);
  const size = Math.min(DIRT_MAX_SIZE, layer.size | 0);
  const argb = layer.argb | 0;
  const aMax = argb >> 24;
  const rMax = (argb >> 16) & 0xff;
  const gMax = (argb >> 8) & 0xff;
  const bMax = argb & 0xff;
  const perlin = layer.func === 1;
  let planes: Uint8Array[] | null = null;
  if (perlin) {
    const peak = Math.max(rMax, gMax, bMax);
    planes = [perlinPlane(size, peak, rand), perlinPlane(size, peak, rand), perlinPlane(size, peak, rand)];
  }
  const data = new Uint8Array(size * size * size * 4);
  let i = 0;
  for (let z = 0; z < size; z++) {
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const n = planes
          ? planes[0][size * z + y] + planes[1][size * z + x] + planes[2][size * y + x]
          : rand() & 0xff;
        data[i] = rMax ? n % rMax : 0;
        data[i + 1] = gMax ? n % gMax : 0;
        data[i + 2] = bMax ? n % bMax : 0;
        data[i + 3] = aMax ? n % aMax : 0;
        i += 4;
      }
    }
  }
  return { size, data, add: layer.formula === 1 };
}

/**
 * A size×size perlin plane: octaves of wrapping value-noise grids, 4×4 then
 * doubling while the grid fits the plane, each grid's values below peak at
 * half the amplitude of the one before. Octaves sum around 127, wrapping as
 * bytes.
 */
export function perlinPlane(size: number, peak: number, rand: Rand): Uint8Array {
  let octaves = 1;
  while ((4 << octaves) <= size) octaves++;
  const grids: { freq: number; values: Uint8Array }[] = [];
  let freq = 4;
  let amplitude = 1;
  for (let o = 0; o < octaves; o++) {
    const values = new Uint8Array(freq * freq);
    if (peak) {
      for (let k = 0; k < values.length; k++) values[k] = Math.round((rand() % peak) * amplitude);
    }
    grids.push({ freq, values });
    freq <<= 1;
    amplitude *= 0.5;
  }
  const out = new Uint8Array(size * size);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      let sum = 0;
      for (const grid of grids) {
        sum = sum - 127 + interpolate(grid.values, grid.freq * (row / size), grid.freq * (col / size), grid.freq);
      }
      out[row * size + col] = ((sum & 0xff) + 127) & 0xff;
    }
  }
  return out;
}

/** Bilinear sample of a wrapping width×width byte grid at (a, b). */
function interpolate(grid: Uint8Array, a: number, b: number, width: number): number {
  const a0 = Math.floor(a);
  const b0 = Math.floor(b);
  const a1 = (a0 + 1) % width;
  const b1 = (b0 + 1) % width;
  const fa = a - a0;
  const fb = b - b0;
  const near = grid[b0 * width + a1] * fa + (1 - fa) * grid[b0 * width + a0];
  const far = grid[b1 * width + a1] * fa + (1 - fa) * grid[b1 * width + a0];
  return Math.round(fb * far + (1 - fb) * near) & 0xff;
}
