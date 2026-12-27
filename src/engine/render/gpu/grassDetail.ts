import { GRASS_BLADE_SEGMENTS } from "@engine/managers/grass/grassDistribution";

/**
 * Grass detail levels for weaker GPUs. Grass costs fill: overlapping cards
 * whose atlas is mostly transparent, alpha tested. High is the full look;
 * Medium and Low thin the clumps and trim each card to the part of its atlas
 * cell that can draw. Draw distance pulls the distance LOD in.
 */
export interface GrassDetail {
  /** Fraction of each bin's clumps kept before the distance LOD (1 = all). */
  density: number;
  /** Distance LOD thresholds times this (1 = 22 / 55 / 110 m). */
  distanceScale: number;
  /** Shrink each card to its atlas cell's visible span, row by row. */
  trim: boolean;
  /** The originals' grass: every blade up to GRASS_PLAIN_FAR_DIST, none past it. */
  plain?: boolean;
}

/** Grass Quality: Low, Medium, High. */
export const GRASS_QUALITY_LEVELS: readonly { density: number; trim: boolean }[] = [
  { density: 0.5, trim: true },
  { density: 0.75, trim: true },
  { density: 1, trim: false },
];

/** Grass Draw Distance: Low, Medium, High. */
export const GRASS_DISTANCE_SCALES: readonly number[] = [0.5, 0.75, 1];

export const GRASS_DETAIL_HIGH: GrassDetail = { density: 1, distanceScale: 1, trim: false };
export const GRASS_DETAIL_PLAIN: GrassDetail = { density: 1, distanceScale: 1, trim: false, plain: true };

/** The detail for the menu's Grass Quality and Draw Distance values (0 Low .. 2 High). */
export function grassDetail(quality: number, distance: number): GrassDetail {
  const q = GRASS_QUALITY_LEVELS[clampLevel(quality, GRASS_QUALITY_LEVELS.length)];
  return { density: q.density, distanceScale: GRASS_DISTANCE_SCALES[clampLevel(distance, GRASS_DISTANCE_SCALES.length)], trim: q.trim };
}

function clampLevel(value: number, count: number): number {
  const v = Math.floor(Number(value));
  return Number.isFinite(v) ? Math.max(0, Math.min(count - 1, v)) : count - 1;
}

/** Atlas cells (2 x 2) and card rows (segment boundaries) the trim table covers. */
export const GRASS_TRIM_CELLS = 4;
export const GRASS_TRIM_ROWS = GRASS_BLADE_SEGMENTS + 1;
/**
 * Texels counted as visible: alpha at or above the alpha test divided by
 * the shader's mip alpha boost two mips down (1.5), so blades keep their
 * body a little way into the distance.
 */
export const GRASS_TRIM_BOOST = 1.5;
/** Texels of margin each side: bilinear filtering plus two mips of blur. */
export const GRASS_TRIM_MARGIN = 3;

/**
 * Per atlas cell and card row, the span of the cell (u across, the cell's
 * own 0..1) that cards keep: rgba8 texels, r = start, g = end, rounded
 * outward; start > end when the row has nothing to draw. Row r's span
 * covers the card bands either side of it, so the straight card edges
 * between two rows hold every visible texel of the band they enclose.
 * `alpha` rows are v (row y at v = (y + 0.5) / height), as the shader samples.
 */
export function computeGrassTrim(alpha: Uint8Array, width: number, height: number, alphaTest: number): Uint8Array {
  const out = new Uint8Array(GRASS_TRIM_ROWS * GRASS_TRIM_CELLS * 4);
  const cellW = Math.floor(width / 2);
  const cellH = Math.floor(height / 2);
  const threshold = Math.max(1, Math.ceil((alphaTest / GRASS_TRIM_BOOST) * 255));
  const segs = GRASS_BLADE_SEGMENTS;
  for (let cell = 0; cell < GRASS_TRIM_CELLS; cell++) {
    const x0 = (cell % 2) * cellW;
    const y0 = Math.floor(cell / 2) * cellH;
    // Visible column span of each band (segment) of the cell.
    const bands: [number, number][] = [];
    for (let s = 0; s < segs; s++) {
      const top = Math.max(0, Math.floor((s / segs) * cellH) - GRASS_TRIM_MARGIN);
      const bottom = Math.min(cellH, Math.ceil(((s + 1) / segs) * cellH) + GRASS_TRIM_MARGIN);
      let min = cellW;
      let max = -1;
      for (let y = top; y < bottom; y++) {
        const row = (y0 + y) * width + x0;
        for (let x = 0; x < cellW; x++) {
          if (alpha[row + x] < threshold) continue;
          if (x < min) min = x;
          if (x > max) max = x;
        }
      }
      bands.push([min, max]);
    }
    for (let r = 0; r < GRASS_TRIM_ROWS; r++) {
      let min = cellW;
      let max = -1;
      for (const s of [r - 1, r]) {
        if (s < 0 || s >= segs) continue;
        min = Math.min(min, bands[s][0]);
        max = Math.max(max, bands[s][1]);
      }
      const o = (cell * GRASS_TRIM_ROWS + r) * 4;
      if (max < min) {
        out[o] = 255;
        out[o + 1] = 0;
      } else {
        // Texel x covers u in [x, x + 1] / cellW.
        const start = Math.max(0, (min - GRASS_TRIM_MARGIN) / cellW);
        const end = Math.min(1, (max + 1 + GRASS_TRIM_MARGIN) / cellW);
        out[o] = Math.floor(start * 255);
        out[o + 1] = Math.ceil(end * 255);
      }
      out[o + 3] = 255;
    }
  }
  return out;
}

/** Share of the untrimmed card area the trim keeps (for reporting and tests). */
export function grassTrimCoverage(trim: Uint8Array): number {
  let kept = 0;
  let cells = 0;
  for (let cell = 0; cell < GRASS_TRIM_CELLS; cell++) {
    for (let s = 0; s < GRASS_BLADE_SEGMENTS; s++) {
      const a = (cell * GRASS_TRIM_ROWS + s) * 4;
      const b = a + 4;
      const span = (o: number) => Math.max(0, trim[o + 1] - trim[o]) / 255;
      kept += (span(a) + span(b)) / 2;
      cells++;
    }
  }
  return cells ? kept / cells : 1;
}
