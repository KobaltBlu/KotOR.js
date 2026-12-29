import { GRASS_BLADE_SEGMENTS } from "@engine/managers/grass/grassDistribution";

/**
 * Grass detail levels for weaker GPUs. Grass costs fill: overlapping cards
 * whose atlas is mostly transparent, alpha tested. Every level draws only the
 * part of each card its atlas cell needs. High is the full look: it keeps
 * every texel that can draw. Medium and Low thin the clumps and trim closer,
 * past the faint edges blades gain in the distance. Draw distance pulls the
 * distance LOD in.
 */
export interface GrassDetail {
  /** Fraction of each bin's clumps kept before the distance LOD (1 = all). */
  density: number;
  /** Distance LOD thresholds times this (1 = 22 / 55 / 110 m). */
  distanceScale: number;
  /** Trim cards closer (computeGrassTrim) than the spans that hold every texel (computeGrassSpans). */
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
    // Texel x covers u in [x, x + 1] / cellW.
    writeCardRows(out, cell, bands.map(([min, max]): Span => max < min ? EMPTY_SPAN
      : [Math.max(0, (min - GRASS_TRIM_MARGIN) / cellW), Math.min(1, (max + 1 + GRASS_TRIM_MARGIN) / cellW)]));
  }
  return out;
}

/** The last mip the nearer of the two full tables covers (as in odysseyGrass.wgsl). */
export const GRASS_NEAR_MIP = 3;

/** A stretch of a cell's u, start to end; EMPTY_SPAN when nothing is in it. */
type Span = readonly [number, number];
const EMPTY_SPAN: Span = [1, 0];

/** Turn the spans of a cell's bands into its rows, each covering the bands either side of it. */
function writeCardRows(out: Uint8Array, cell: number, bands: readonly Span[]): void {
  for (let r = 0; r < GRASS_TRIM_ROWS; r++) {
    let start = 1;
    let end = 0;
    for (const s of [r - 1, r]) {
      if (s < 0 || s >= bands.length || bands[s][0] > bands[s][1]) continue;
      start = Math.min(start, bands[s][0]);
      end = Math.max(end, bands[s][1]);
    }
    const o = (cell * GRASS_TRIM_ROWS + r) * 4;
    out[o] = start > end ? 255 : Math.floor(start * 255);
    out[o + 1] = start > end ? 0 : Math.ceil(end * 255);
    out[o + 3] = 255;
  }
}

/**
 * The same table as computeGrassTrim, but holding everything the shader can
 * draw while it samples mips 0 to `lastMip`: each mip is tested against the
 * alpha test as the shader's boost lowers it by the next mip, and a texel
 * reaches half a texel past its edges (bilinear filtering). `finerMips` is how
 * many mips finer the uploaded atlas is than `alpha` (upscaled textures),
 * which boosts the alpha that much further.
 */
export function computeGrassSpans(alpha: Uint8Array, width: number, height: number, alphaTest: number, lastMip: number, finerMips = 0): Uint8Array {
  const out = new Uint8Array(GRASS_TRIM_ROWS * GRASS_TRIM_CELLS * 4);
  const segs = GRASS_BLADE_SEGMENTS;
  const bands = Array.from({ length: GRASS_TRIM_CELLS }, () => Array.from({ length: segs }, (): [number, number] => [1, 0]));
  let level: ArrayLike<number> = alpha;
  let w = width;
  let h = height;
  for (let mip = 0; mip <= lastMip; mip++) {
    const threshold = (alphaTest / (1 + 0.25 * (mip + 1 + Math.max(0, finerMips)))) * 255;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (level[y * w + x] < threshold) continue;
        for (let cell = 0; cell < GRASS_TRIM_CELLS; cell++) {
          // The texel's reach in the cell's own 0..1.
          const u0 = Math.max(0, ((x - 0.5) / w) * 2 - (cell % 2));
          const u1 = Math.min(1, ((x + 1.5) / w) * 2 - (cell % 2));
          const v0 = Math.max(0, ((y - 0.5) / h) * 2 - Math.floor(cell / 2));
          const v1 = Math.min(1, ((y + 1.5) / h) * 2 - Math.floor(cell / 2));
          if (u0 >= u1 || v0 >= v1) continue;
          for (let s = Math.floor(v0 * segs); s < segs && s < v1 * segs; s++) {
            const band = bands[cell][s];
            band[0] = Math.min(band[0], u0);
            band[1] = Math.max(band[1], u1);
          }
        }
      }
    }
    if (w === 1 && h === 1) break;
    [level, w, h] = halveAlpha(level, w, h);
  }
  bands.forEach((spans, cell) => writeCardRows(out, cell, spans));
  return out;
}

/** The next mip of an alpha channel: each texel the mean of the four it covers. */
function halveAlpha(alpha: ArrayLike<number>, width: number, height: number): [Float32Array, number, number] {
  const w = Math.max(1, width >> 1);
  const h = Math.max(1, height >> 1);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.min(height - 1, y * 2) * width;
    const y1 = Math.min(height - 1, y * 2 + 1) * width;
    for (let x = 0; x < w; x++) {
      const x0 = Math.min(width - 1, x * 2);
      const x1 = Math.min(width - 1, x * 2 + 1);
      out[y * w + x] = (alpha[y0 + x0] + alpha[y0 + x1] + alpha[y1 + x0] + alpha[y1 + x1]) / 4;
    }
  }
  return [out, w, h];
}

/** Tables the shader picks from, top to bottom: full to GRASS_NEAR_MIP, full at any mip, trimmed closer. */
export const GRASS_TRIM_TABLES = 3;

/** Every trim table of an atlas as one texture's texels (GRASS_TRIM_ROWS wide, GRASS_TRIM_CELLS rows a table). */
export function grassTrimTables(alpha: Uint8Array, width: number, height: number, alphaTest: number, finerMips = 0): Uint8Array {
  const tables = [
    computeGrassSpans(alpha, width, height, alphaTest, GRASS_NEAR_MIP, finerMips),
    computeGrassSpans(alpha, width, height, alphaTest, Infinity, finerMips),
    computeGrassTrim(alpha, width, height, alphaTest),
  ];
  const out = new Uint8Array(tables.reduce((sum, table) => sum + table.length, 0));
  tables.forEach((table, i) => out.set(table, i * table.length));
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
