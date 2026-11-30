/**
 * Renderer-free TGA decoding to RGBA8.
 *
 * Output rows are bottom-up (row 0 is the bottom of the picture), which is
 * the order the game uploads textures in: texel row 0 sits at v = 0. Upright
 * consumers (canvases) flip rows when drawing.
 *
 * Supports colour-mapped (1/9), true-colour (2/10, 16/24/32 bpp) and
 * greyscale (3/11, 8/16 bpp) images, RLE or raw. A picture whose height is six
 * times its width is a cube map: `faces` holds each square face in file order.
 */
export interface DecodedTGA {
  width: number;
  /** Full picture height (6 * width for cube maps). */
  height: number;
  /** RGBA8, bottom-up rows. */
  data: Uint8Array;
  /** Square faces for cube maps (bottom-up rows each), else null. */
  faces: Uint8Array[] | null;
  /** Descriptor bits 4-5: 0 bottom-left, 1 bottom-right, 2 top-left, 3 top-right. */
  origin: number;
  /** True when the source has an alpha channel. */
  hasAlpha: boolean;
}

const TYPE_INDEXED = 1, TYPE_RGB = 2, TYPE_GREY = 3, TYPE_RLE_INDEXED = 9, TYPE_RLE_RGB = 10, TYPE_RLE_GREY = 11;

export function decodeTGA(buffer: Uint8Array): DecodedTGA {
  if (buffer.length < 18) throw new Error('TGA: not enough data for a header');
  const idLength = buffer[0];
  const colormapType = buffer[1];
  const imageType = buffer[2];
  const colormapIndex = buffer[3] | (buffer[4] << 8);
  const colormapLength = buffer[5] | (buffer[6] << 8);
  const colormapSize = buffer[7];
  const width = buffer[12] | (buffer[13] << 8);
  const height = buffer[14] | (buffer[15] << 8);
  const pixelSize = buffer[16];
  const descriptor = buffer[17];
  const origin = (descriptor & 0x30) >> 4;
  if (width <= 0 || height <= 0) throw new Error('TGA: invalid image size');

  const rle = imageType === TYPE_RLE_INDEXED || imageType === TYPE_RLE_RGB || imageType === TYPE_RLE_GREY;
  const indexed = imageType === TYPE_INDEXED || imageType === TYPE_RLE_INDEXED;
  const grey = imageType === TYPE_GREY || imageType === TYPE_RLE_GREY;
  if (!indexed && !grey && imageType !== TYPE_RGB && imageType !== TYPE_RLE_RGB) throw new Error(`TGA: unsupported image type ${imageType}`);

  let offset = 18 + idLength;
  let palette: Uint8Array | null = null;
  if (colormapType === 1) {
    const entryBytes = Math.ceil(colormapSize / 8);
    const count = colormapLength;
    palette = new Uint8Array(256 * 4);
    for (let i = 0; i < count; i++) {
      const at = offset + i * entryBytes;
      const p = (colormapIndex + i) * 4;
      if (p + 3 >= palette.length) break;
      readColor(buffer, at, colormapSize, palette, p);
    }
    offset += count * entryBytes;
  } else if (indexed) {
    throw new Error('TGA: indexed image without a colour map');
  }

  const bytesPerPixel = Math.ceil(pixelSize / 8);
  const pixelCount = width * height;
  const raw = rle ? decodeRLE(buffer, offset, pixelCount, bytesPerPixel) : buffer.subarray(offset, offset + pixelCount * bytesPerPixel);
  if (raw.length < pixelCount * bytesPerPixel) throw new Error('TGA: truncated pixel data');

  // Decode in file order first.
  const file = new Uint8Array(pixelCount * 4);
  for (let i = 0; i < pixelCount; i++) {
    const at = i * bytesPerPixel;
    const o = i * 4;
    if (indexed) {
      const p = raw[at] * 4;
      file[o] = palette![p]; file[o + 1] = palette![p + 1]; file[o + 2] = palette![p + 2]; file[o + 3] = palette![p + 3];
    } else if (grey) {
      const v = raw[at];
      file[o] = v; file[o + 1] = v; file[o + 2] = v;
      file[o + 3] = bytesPerPixel > 1 ? raw[at + 1] : 255;
    } else {
      readColor(raw, at, pixelSize, file, o);
    }
  }

  const hasAlpha = (!indexed && !grey && pixelSize === 32) || (grey && bytesPerPixel > 1) || (indexed && colormapSize === 32);
  const faceCount = height === width * 6 ? 6 : 1;
  const rightToLeft = (origin & 1) !== 0;
  const topDown = (origin & 2) !== 0;

  if (faceCount === 1) {
    return { width, height, data: reorder(file, width, height, rightToLeft, topDown), faces: null, origin, hasAlpha };
  }
  const faceBytes = width * width * 4;
  const faces: Uint8Array[] = [];
  for (let f = 0; f < 6; f++) faces.push(reorder(file.subarray(f * faceBytes, (f + 1) * faceBytes), width, width, rightToLeft, topDown));
  const data = new Uint8Array(file.length);
  faces.forEach((face, f) => data.set(face, f * faceBytes));
  return { width, height, data, faces, origin, hasAlpha };
}

/** Reorder file-order pixels into bottom-up, left-to-right rows. */
function reorder(file: Uint8Array, width: number, height: number, rightToLeft: boolean, topDown: boolean): Uint8Array {
  if (!rightToLeft && !topDown) return new Uint8Array(file);
  const out = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const srcRow = topDown ? height - 1 - y : y;
    for (let x = 0; x < width; x++) {
      const srcX = rightToLeft ? width - 1 - x : x;
      const s = (srcRow * width + srcX) * 4;
      const d = (y * width + x) * 4;
      out[d] = file[s]; out[d + 1] = file[s + 1]; out[d + 2] = file[s + 2]; out[d + 3] = file[s + 3];
    }
  }
  return out;
}

/** Read a BGR(A) or 15/16-bit colour into RGBA. */
function readColor(src: Uint8Array, at: number, bits: number, out: Uint8Array, o: number): void {
  if (bits === 15 || bits === 16) {
    const v = src[at] | (src[at + 1] << 8);
    out[o] = ((v >> 10) & 0x1f) * 255 / 31;
    out[o + 1] = ((v >> 5) & 0x1f) * 255 / 31;
    out[o + 2] = (v & 0x1f) * 255 / 31;
    out[o + 3] = 255;
    return;
  }
  out[o] = src[at + 2];
  out[o + 1] = src[at + 1];
  out[o + 2] = src[at];
  out[o + 3] = bits === 32 ? src[at + 3] : 255;
}

function decodeRLE(src: Uint8Array, offset: number, pixelCount: number, bytesPerPixel: number): Uint8Array {
  const out = new Uint8Array(pixelCount * bytesPerPixel);
  let pixels = 0;
  let at = offset;
  while (pixels < pixelCount && at < src.length) {
    const header = src[at++];
    const count = (header & 0x7f) + 1;
    if (header & 0x80) {
      for (let i = 0; i < count && pixels < pixelCount; i++, pixels++) {
        for (let b = 0; b < bytesPerPixel; b++) out[pixels * bytesPerPixel + b] = src[at + b];
      }
      at += bytesPerPixel;
    } else {
      for (let i = 0; i < count && pixels < pixelCount; i++, pixels++) {
        for (let b = 0; b < bytesPerPixel; b++) out[pixels * bytesPerPixel + b] = src[at++];
      }
    }
  }
  return out;
}
