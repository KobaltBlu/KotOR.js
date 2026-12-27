/**
 * Height bump maps (TXI isbumpmap on a one-channel picture) become normal
 * maps as they load, as both games do: the slope to the next column and the
 * next row, wrapping at the edges, scaled by bumpmapscaling. Red leans along
 * the rows, green against the columns, blue points out. Alpha carries the
 * height itself, for shading that wants it (Enhanced Water).
 */

export interface NormalLevel {
  /** RGBA rows in the order of the heights. */
  data: Uint8Array;
  width: number;
  height: number;
}

const powerOfTwo = (n: number): boolean => (n & (n - 1)) === 0;

/**
 * The side a height map converts at: its own when a power of two, one less
 * when that makes it one, or 0 when it can't convert.
 */
export function heightMapSide(side: number): number {
  if (side < 1) return 0;
  if (powerOfTwo(side)) return side;
  return powerOfTwo(side - 1) ? side - 1 : 0;
}

const encode = (n: number): number => Math.trunc(n * 127 + 128);

/** The full-size normal map of a height field (`stride` heights a row, `rows` rows), or null when its size can't convert. */
export function heightsToNormals(heights: ArrayLike<number>, stride: number, rows: number, scaling: number): NormalLevel | null {
  const width = heightMapSide(stride);
  const height = heightMapSide(rows);
  if (!width || !height) return null;
  const data = new Uint8Array(width * height * 4);
  let o = 0;
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    const next = ((y + 1) % rows) * stride;
    for (let x = 0; x < width; x++) {
      const h = heights[row + x];
      const dx = (h - heights[row + (x + 1) % stride]) / 255 * scaling;
      const dy = (h - heights[next + x]) / 255 * scaling;
      const length = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      data[o] = encode(dy * length);
      data[o + 1] = encode(-dx * length);
      data[o + 2] = encode(length);
      data[o + 3] = h;
      o += 4;
    }
  }
  return { data, width, height };
}

/**
 * The next smaller level: each texel the averaged direction of the four it
 * covers. The 4x4 level leans half as much and the ones below lie flat, so
 * far-off bumps fade out instead of shimmering.
 */
export function halveNormals(level: NormalLevel): NormalLevel {
  const { data: from, width: w, height: h } = level;
  const width = Math.max(1, w >> 1);
  const height = Math.max(1, h >> 1);
  const data = new Uint8Array(width * height * 4);
  const flat = width === 1 || height === 1 || (width === 2 && height === 2);
  const lean = width === 4 && height === 4 ? 0.5 : 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let nx = 0, ny = 0, nz = 0, tall = 0;
      for (let k = 0; k < 4; k++) {
        const i = (((y * 2 + (k >> 1)) % h) * w + (x * 2 + (k & 1)) % w) * 4;
        nx += from[i] / 127 - 1;
        ny += from[i + 1] / 127 - 1;
        nz += from[i + 2] / 127 - 1;
        tall += from[i + 3];
      }
      nx *= lean;
      ny *= lean;
      const length = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (flat || length === 0) { nx = 0; ny = 0; nz = 1; } else { nx /= length; ny /= length; nz /= length; }
      const o = (y * width + x) * 4;
      data[o] = encode(nx);
      data[o + 1] = encode(ny);
      data[o + 2] = encode(nz);
      data[o + 3] = Math.round(tall / 4);
    }
  }
  return { data, width, height };
}

/** A height map as a normal map with all its smaller levels, or null when its size can't convert. */
export function heightNormalLevels(heights: ArrayLike<number>, stride: number, rows: number, scaling: number): NormalLevel[] | null {
  const first = heightsToNormals(heights, stride, rows, scaling);
  if (!first) return null;
  const levels = [first];
  for (let last = first; last.width > 1 || last.height > 1;) levels.push(last = halveNormals(last));
  return levels;
}
