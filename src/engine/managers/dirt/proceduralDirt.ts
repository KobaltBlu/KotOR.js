import type { IAreaDirtLayer } from "@core/interface/area/IAreaDirtProperties";

/** Scene dirt texture resrefs for dirt slots 0..2 (MDL dirtTexture 1..3). */
export const DIRT_TEXTURE_NAMES = ['dirtytex', 'dirtytex2', 'dirtytex3'] as const;

/** World units to dirt UVs for worldspace dirt. */
export const DIRT_WORLD_SCALE = 0.1;

/** An MDL node's dirtTexture (1-based) as a dirt slot 0..2. */
export function dirtSlot(dirtTexture: number | undefined): number {
  return Math.max(0, Math.min(2, ((dirtTexture ?? 1) | 0) - 1));
}

/** A square RGBA8 dirt image. */
export interface DirtPixels {
  size: number;
  data: Uint8Array;
}

/**
 * Fill a size×size RGBA image from an ARE dirt layer: formula 1 sums three
 * value-noise fields, otherwise each texel is random; each channel is the
 * noise modulo that channel's ARGB maximum. Null when the layer has no size.
 */
export function generateDirtPixels(layer: IAreaDirtLayer, random: () => number = Math.random): DirtPixels | null {
  if (!layer || (layer.size | 0) <= 0) return null;
  const size = Math.min(512, layer.size | 0);
  const argb = layer.argb >>> 0;
  const aMax = (argb >>> 24) & 0xff;
  const rMax = (argb >>> 16) & 0xff;
  const gMax = (argb >>> 8) & 0xff;
  const bMax = argb & 0xff;
  const data = new Uint8Array(size * size * 4);
  let fields: Uint8Array[] | null = null;
  if (layer.formula === 1) {
    const peak = Math.max(rMax, gMax, bMax, aMax, 1);
    fields = [valueNoiseField(size, peak, random), valueNoiseField(size, peak, random), valueNoiseField(size, peak, random)];
  }
  for (let idx = 0; idx < size * size; idx++) {
    const noise = fields ? fields[0][idx] + fields[1][idx] + fields[2][idx] : (random() * 256) | 0;
    const i = idx * 4;
    data[i] = rMax ? noise % rMax : 0;
    data[i + 1] = gMax ? noise % gMax : 0;
    data[i + 2] = bMax ? noise % bMax : 0;
    data[i + 3] = aMax ? noise % aMax : 0;
  }
  return { size, data };
}

/** Bilinear value noise over a coarse grid of random corners in [0, peak). */
export function valueNoiseField(size: number, peak: number, random: () => number = Math.random): Uint8Array {
  const out = new Uint8Array(size * size);
  const grid = Math.max(2, Math.min(16, (size / 8) | 0));
  const corners: number[] = [];
  for (let i = 0; i < (grid + 1) * (grid + 1); i++) corners.push(random() * peak);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * grid;
      const fy = (y / size) * grid;
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const x1 = Math.min(grid, x0 + 1), y1 = Math.min(grid, y0 + 1);
      const tx = fx - x0, ty = fy - y0;
      const c00 = corners[y0 * (grid + 1) + x0], c10 = corners[y0 * (grid + 1) + x1];
      const c01 = corners[y1 * (grid + 1) + x0], c11 = corners[y1 * (grid + 1) + x1];
      const a = c00 * (1 - tx) + c10 * tx;
      const b = c01 * (1 - tx) + c11 * tx;
      out[y * size + x] = Math.max(0, Math.min(255, (a * (1 - ty) + b * ty) | 0));
    }
  }
  return out;
}
