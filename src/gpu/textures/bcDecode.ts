/**
 * CPU decoders for BC1/BC2/BC3 (DXT1/3/5), used when the device lacks
 * 'texture-compression-bc' or a level's size isn't block-aligned. Output is
 * RGBA8 with the same row order as the blocks.
 */
export type BCFormat = 'bc1' | 'bc2' | 'bc3';

export function bcBlockBytes(format: BCFormat): number {
  return format === 'bc1' ? 8 : 16;
}

/** Byte length of a BC level. */
export function bcLevelBytes(format: BCFormat, width: number, height: number): number {
  return Math.max(1, Math.ceil(width / 4)) * Math.max(1, Math.ceil(height / 4)) * bcBlockBytes(format);
}

/**
 * Decode one BC level to RGBA8. `opaqueBC1` treats BC1 as RGB-only (the
 * 3-colour mode's fourth entry decodes black but opaque), matching how the
 * game uploads DXT1 as GL_COMPRESSED_RGB_S3TC_DXT1.
 */
export function decodeBC(format: BCFormat, data: Uint8Array, width: number, height: number, opaqueBC1 = true): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  const blocksX = Math.max(1, Math.ceil(width / 4));
  const blocksY = Math.max(1, Math.ceil(height / 4));
  const blockBytes = bcBlockBytes(format);
  const colors = new Uint8Array(16);
  const alpha = new Uint8Array(16);
  for (let by = 0; by < blocksY; by++) {
    for (let bx = 0; bx < blocksX; bx++) {
      const block = (by * blocksX + bx) * blockBytes;
      if (block + blockBytes > data.length) return out;
      const colorAt = format === 'bc1' ? block : block + 8;
      const punchThrough = decodeColors(data, colorAt, colors, format === 'bc1');
      if (format === 'bc2') decodeExplicitAlpha(data, block, alpha);
      else if (format === 'bc3') decodeInterpolatedAlpha(data, block, alpha);
      const indices = data[colorAt + 4] | (data[colorAt + 5] << 8) | (data[colorAt + 6] << 16) | (data[colorAt + 7] << 24);
      for (let py = 0; py < 4; py++) {
        const y = by * 4 + py;
        if (y >= height) break;
        for (let px = 0; px < 4; px++) {
          const x = bx * 4 + px;
          if (x >= width) continue;
          const texel = py * 4 + px;
          const ci = (indices >>> (texel * 2)) & 3;
          const o = (y * width + x) * 4;
          out[o] = colors[ci * 4];
          out[o + 1] = colors[ci * 4 + 1];
          out[o + 2] = colors[ci * 4 + 2];
          if (format === 'bc1') out[o + 3] = punchThrough && ci === 3 && !opaqueBC1 ? 0 : 255;
          else out[o + 3] = alpha[texel];
        }
      }
    }
  }
  return out;
}

/** Fill the 4-entry RGBA palette; returns true when BC1 uses 3-colour mode. */
function decodeColors(data: Uint8Array, at: number, out: Uint8Array, allowThreeColor: boolean): boolean {
  const c0 = data[at] | (data[at + 1] << 8);
  const c1 = data[at + 2] | (data[at + 3] << 8);
  unpack565(c0, out, 0);
  unpack565(c1, out, 4);
  const three = allowThreeColor && c0 <= c1;
  for (let i = 0; i < 3; i++) {
    const a = out[i], b = out[4 + i];
    if (three) {
      out[8 + i] = (a + b) >> 1;
      out[12 + i] = 0;
    } else {
      out[8 + i] = Math.round((2 * a + b) / 3);
      out[12 + i] = Math.round((a + 2 * b) / 3);
    }
  }
  out[3] = out[7] = out[11] = out[15] = 255;
  return three;
}

function unpack565(c: number, out: Uint8Array, o: number): void {
  const r = (c >> 11) & 0x1f, g = (c >> 5) & 0x3f, b = c & 0x1f;
  out[o] = (r << 3) | (r >> 2);
  out[o + 1] = (g << 2) | (g >> 4);
  out[o + 2] = (b << 3) | (b >> 2);
}

function decodeExplicitAlpha(data: Uint8Array, at: number, out: Uint8Array): void {
  for (let i = 0; i < 8; i++) {
    const byte = data[at + i];
    out[i * 2] = (byte & 0x0f) * 17;
    out[i * 2 + 1] = (byte >> 4) * 17;
  }
}

function decodeInterpolatedAlpha(data: Uint8Array, at: number, out: Uint8Array): void {
  const a0 = data[at], a1 = data[at + 1];
  const palette = [a0, a1, 0, 0, 0, 0, 0, 0];
  if (a0 > a1) {
    for (let i = 1; i < 7; i++) palette[i + 1] = Math.round(((7 - i) * a0 + i * a1) / 7);
  } else {
    for (let i = 1; i < 5; i++) palette[i + 1] = Math.round(((5 - i) * a0 + i * a1) / 5);
    palette[6] = 0;
    palette[7] = 255;
  }
  // 48 bits of 3-bit indices, little-endian.
  let lo = data[at + 2] | (data[at + 3] << 8) | (data[at + 4] << 16);
  let hi = data[at + 5] | (data[at + 6] << 8) | (data[at + 7] << 16);
  for (let i = 0; i < 8; i++) { out[i] = palette[lo & 7]; lo >>= 3; }
  for (let i = 8; i < 16; i++) { out[i] = palette[hi & 7]; hi >>= 3; }
}
