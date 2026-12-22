/**
 * Windows-1252 text codec.
 *
 * The game's text (TLK, GFF strings, 2DA cells, resrefs) is single-byte Windows-1252.
 * Browsers decode that through TextDecoder('latin1'), which per the WHATWG Encoding
 * standard *is* Windows-1252: bytes 0x80-0x9F become characters like ’ (U+2019) and
 * … (U+2026). Encoding must be the exact inverse, or those characters can't be written
 * back (`charCode & 0xFF` turns ’ into 0x19). These helpers keep both directions in step
 * for all 256 byte values.
 */

const decoder = new TextDecoder('latin1');

/** Character for each byte value. */
const BYTE_TO_CHAR: string[] = Array.from(decoder.decode(Uint8Array.from({ length: 256 }, (_, i) => i)));

/** Byte value for each character the code page can represent. */
const CHAR_TO_BYTE: Map<number, number> = new Map(BYTE_TO_CHAR.map((ch, byte) => [ch.charCodeAt(0), byte]));

/** Byte written for characters the code page has no byte for. */
export const WINDOWS1252_REPLACEMENT = 0x3F; // '?'

/** Decode Windows-1252 bytes to a string. */
export function decodeWindows1252(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

/** The character for one Windows-1252 byte. */
export function windows1252Char(byte: number): string {
  return BYTE_TO_CHAR[byte & 0xFF];
}

/** The Windows-1252 byte for one UTF-16 code unit, or WINDOWS1252_REPLACEMENT. */
export function windows1252Byte(charCode: number): number {
  return CHAR_TO_BYTE.get(charCode) ?? WINDOWS1252_REPLACEMENT;
}

/** Encode a string to Windows-1252 bytes (one byte per UTF-16 code unit). */
export function encodeWindows1252(value: string): Uint8Array {
  const out = new Uint8Array(value.length);
  for(let i = 0; i < value.length; i++){
    const code = value.charCodeAt(i);
    // ASCII and most of Latin-1 map to themselves; only look up the rest.
    out[i] = (code < 0x80 || (code >= 0xA0 && code <= 0xFF)) ? code : windows1252Byte(code);
  }
  return out;
}
