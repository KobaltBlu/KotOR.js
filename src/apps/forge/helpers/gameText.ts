/**
 * Text files as bytes and back. The games' own text (scripts, layouts, texture
 * info) is Windows-1252; files made elsewhere may be UTF-8.
 *
 * @file gameText.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { decodeWindows1252, encodeWindows1252 } from "@core/binary/windows1252";

export type TextEncodingName = "windows-1252" | "utf-8";

const isAscii = (bytes: Uint8Array): boolean => bytes.every((byte) => byte < 0x80);

/** Which encoding a file is in. Plain ASCII is the same in both, so what the games read is the answer. */
export function textEncodingOf(bytes: Uint8Array): TextEncodingName {
  if (isAscii(bytes)) return "windows-1252";
  try {
    // Accented Windows-1252 text is almost never valid UTF-8.
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return "utf-8";
  } catch {
    return "windows-1252";
  }
}

export function decodeGameText(bytes: Uint8Array | null | undefined): string {
  if (!bytes?.length) return "";
  return textEncodingOf(bytes) === "utf-8" ? new TextDecoder("utf-8").decode(bytes) : decodeWindows1252(bytes);
}

/** Text with characters Windows-1252 has no byte for is written as UTF-8 rather than lose them. */
export function encodeGameText(text: string, encoding: TextEncodingName = "windows-1252"): Uint8Array {
  if (encoding === "windows-1252") {
    const bytes = encodeWindows1252(text);
    if (decodeWindows1252(bytes) === text) return bytes;
  }
  return new TextEncoder().encode(text);
}
