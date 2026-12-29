/**
 * Changing what is in an ERF, HAK, MOD, SAV or RIM archive: each change makes the
 * archive's new bytes, and those of the archives it is inside.
 *
 * @file archiveEdit.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { ERFObject } from "@core/resource/ERFObject";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { RIMObject } from "@core/resource/RIMObject";
import { RESREF_CHARACTERS, resRefProblem } from "@apps/forge/helpers/resRefName";
import { archiveEntries, type BrowsableArchive } from "@apps/forge/helpers/browsableArchive";

export interface ArchiveFile {
  resRef: string;
  resType: number;
  data: Uint8Array;
}

const DESCRIPTION_STRREF_OFFSET = 40;

/** The name and type a file goes into an archive under, or why it can't. */
export function archiveNameFor(filename: string): { resRef: string; resType: number } | { problem: string } {
  const dot = filename.lastIndexOf(".");
  const resRef = (dot < 0 ? filename : filename.slice(0, dot)).trim().toLowerCase();
  const ext = dot < 0 ? "" : filename.slice(dot + 1).trim().toLowerCase();
  const resType = Object.prototype.hasOwnProperty.call(ResourceTypes, ext) ? (ResourceTypes as Record<string, unknown>)[ext] : undefined;
  if (typeof resType !== "number") return { problem: ext ? `the game has no ".${ext}" files` : "it has no extension" };
  if (!resRef) return { problem: "it has no name" };
  if (resRef.length > 16) return { problem: "names can have up to 16 characters" };
  if (resRefProblem(resRef)) return { problem: `names can only have ${RESREF_CHARACTERS}` };
  return { resRef, resType };
}

export const sameEntry = (a: { resRef: string; resType: number }, b: { resRef: string; resType: number }): boolean =>
  a.resType === b.resType && a.resRef.toLowerCase() === b.resRef.toLowerCase();

/** Every file of an archive with its bytes. */
export async function archiveFiles(archive: BrowsableArchive): Promise<ArchiveFile[]> {
  const files: ArchiveFile[] = [];
  const entries = archiveEntries(archive);
  for (let i = 0; i < entries.length; i++) {
    const { resRef, resType, resId } = entries[i];
    // By place, not by name: two files may have the same name.
    const data = archive instanceof RIMObject
      ? await archive.getResourceBuffer(archive.resources[i])
      : await archive.getResourceBuffer(archive.resources[resId]);
    files.push({ resRef, resType, data });
  }
  return files;
}

/** The bytes of an archive like this one that holds these files. */
export function buildArchive(like: BrowsableArchive, files: ArchiveFile[]): Uint8Array {
  if (like instanceof RIMObject) return RIMObject.buildFromResourceEntries(files);
  const archive = new ERFObject();
  archive.header.fileType = like.header.fileType;
  archive.header.fileVersion = like.header.fileVersion || "V1.0";
  archive.localizedStrings = like.localizedStrings;
  files.forEach((file, resId) => {
    archive.resources.push({ offset: -1, size: file.data.length, data: file.data });
    archive.keyList.push({ resRef: file.resRef.toLowerCase(), resId, resType: file.resType, unused: 0 });
  });
  const bytes = archive.getExportBuffer();
  new DataView(bytes.buffer, bytes.byteOffset).setUint32(DESCRIPTION_STRREF_OFFSET, (like.header.DescriptionStrRef ?? 0) >>> 0, true);
  return bytes;
}

/**
 * An archive's bytes for a file with this extension. An ERF and a hak pak are
 * alike but for the kind named at their start, and the games refuse one whose
 * kind isn't its extension's.
 */
export function archiveBytesFor(bytes: Uint8Array, ext: string = ""): Uint8Array {
  const kind = ext.replace(/^\./, "").toUpperCase();
  const now = String.fromCharCode(...bytes.subarray(0, 4));
  if (!["ERF", "HAK"].includes(kind) || now === `${kind} ` || now === "RIM ") return bytes;
  const out = bytes.slice();
  out.set(new TextEncoder().encode(`${kind} `));
  return out;
}

export interface ArchiveLevel {
  archive: BrowsableArchive;
  /** What it is called in the archive around it. None for the outermost. */
  entry?: { resRef: string; resType: number };
}

/**
 * Change the files of the innermost archive, then store it again in each
 * archive around it. Resolves to the outermost archive's bytes.
 */
export async function editArchive(levels: ArchiveLevel[], edit: (files: ArchiveFile[]) => ArchiveFile[]): Promise<Uint8Array> {
  let bytes = new Uint8Array(0);
  for (let i = levels.length - 1; i >= 0; i--) {
    const files = await archiveFiles(levels[i].archive);
    const inner = levels[i + 1]?.entry;
    const data = bytes;
    bytes = buildArchive(levels[i].archive, inner
      ? files.map((file) => (sameEntry(file, inner) ? { ...file, data } : file))
      : edit(files)) as Uint8Array<ArrayBuffer>;
  }
  return bytes;
}
