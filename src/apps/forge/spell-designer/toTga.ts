const HEADER = 18;

/** Pixels as red, green, blue and alpha from the top left, as a TGA file. One with nothing see-through has no alpha. */
export function toTga(rgba: Uint8Array, width: number, height: number): Uint8Array {
  let isSolid = true;
  for (let i = 3; i < rgba.length && isSolid; i += 4) isSolid = rgba[i] === 255;
  const size = isSolid ? 3 : 4;
  const file = new Uint8Array(HEADER + width * height * size);
  const view = new DataView(file.buffer);
  view.setUint8(2, 2);
  view.setUint16(12, width, true);
  view.setUint16(14, height, true);
  view.setUint8(16, size * 8);
  // How many bits of alpha there are.
  view.setUint8(17, isSolid ? 0 : 8);
  let to = HEADER;
  for (let y = height - 1; y >= 0; y--) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      file[to++] = rgba[from + 2];
      file[to++] = rgba[from + 1];
      file[to++] = rgba[from];
      if (!isSolid) file[to++] = rgba[from + 3];
    }
  }
  return file;
}
