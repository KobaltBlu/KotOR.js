/**
 * Opens any archive the archive browser can show, checking first that its
 * file lists fit inside it.
 *
 * @file browsableArchive.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { ERFObject } from "@core/resource/ERFObject";
import { RIMObject } from "@core/resource/RIMObject";

export type BrowsableArchive = ERFObject | RIMObject;

export interface ArchiveEntry {
  resRef: string;
  resType: number;
  resId: number;
}

export function archiveEntries(archive: BrowsableArchive): ArchiveEntry[] {
  return archive instanceof RIMObject ? archive.resources : archive.keyList;
}

/** Open an archive from its bytes. Throws when they are not a whole archive. */
export async function openArchive(buffer: Uint8Array): Promise<BrowsableArchive> {
  const type = String.fromCharCode(...(buffer?.subarray(0, 4) ?? []));
  const isRim = type === "RIM ";
  if (!isRim && !["ERF ", "MOD ", "SAV ", "HAK "].includes(type)) {
    throw new Error("It is damaged, or not an archive.");
  }
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const fits = (offset: number, count: number, size: number) => offset + count * size <= buffer.byteLength;
  const whole = buffer.byteLength >= (isRim ? 20 : 160) && (isRim
    ? fits(view.getUint32(16, true), view.getUint32(12, true), 32)
    : fits(view.getUint32(24, true), view.getUint32(16, true), 24)
      && fits(view.getUint32(28, true), view.getUint32(16, true), 8));
  if (!whole) {
    throw new Error("It is damaged: its list of files runs past the end.");
  }
  const archive = isRim ? new RIMObject(buffer) : new ERFObject(buffer);
  await archive.load();
  return archive;
}
