/**
 * Checks that a texture file holds the picture its header describes, so a
 * damaged one is refused instead of shown blank.
 *
 * @file imageFileChecks.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const DAMAGED = "It is damaged, or not an image this editor can read.";
const TPC_HEADER_LENGTH = 128;
/** Bytes per pixel of an uncompressed TPC, by encoding. */
const TPC_PIXEL_BYTES: Record<number, number> = { 1: 1, 2: 3, 4: 4, 12: 4 };

export function assertWholeTga(
  header: { FileType: number; width: number; height: number; bitsPerPixel: number; pixelDataOffset: number },
  length: number,
): void {
  // 9 to 11 are the run-length encoded kinds.
  if (header.FileType >= 9 && header.FileType <= 11) {
    throw new Error("It is a compressed TGA. Save it uncompressed and open it again.");
  }
  const bytes = header.width * header.height * header.bitsPerPixel / 8;
  if (![2, 3].includes(header.FileType) || ![8, 24, 32].includes(header.bitsPerPixel)
    || !bytes || header.pixelDataOffset + bytes > length) {
    throw new Error(DAMAGED);
  }
}

export function assertWholeTpc(
  header: { dataSize: number; width: number; height: number; encoding: number },
  length: number,
): void {
  const bytes = header.dataSize || header.width * header.height * (TPC_PIXEL_BYTES[header.encoding] ?? 0);
  if (!header.width || !header.height || !bytes || TPC_HEADER_LENGTH + bytes > length) {
    throw new Error(DAMAGED);
  }
}
