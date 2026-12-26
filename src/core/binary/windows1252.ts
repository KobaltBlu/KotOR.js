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

/** What is told about each character that had no byte, while {@link collectLostCharacters} runs. */
const collectors = new Set<Set<string>>();

/** Whether every character has a byte of its own, so the text comes back as it was. */
export function fitsWindows1252(value: string): boolean {
  for(let i = 0; i < value.length; i++){
    if(!CHAR_TO_BYTE.has(value.charCodeAt(i))) return false;
  }
  return true;
}

/** Run `build`, and list the characters it wrote as '?' because they have no byte. */
export async function collectLostCharacters<T>(build: () => T | Promise<T>): Promise<{ result: T, lost: string[] }> {
  const lost = new Set<string>();
  collectors.add(lost);
  try{
    return { result: await build(), lost: [...lost] };
  }finally{
    collectors.delete(lost);
  }
}

function reportLost(value: string, at: number): void {
  const code = value.charCodeAt(at);
  // The second half of a pair was told of with the first.
  if(code >= 0xDC00 && code <= 0xDFFF && at > 0 && (value.charCodeAt(at - 1) & 0xFC00) === 0xD800) return;
  const character = String.fromCodePoint(value.codePointAt(at)!);
  collectors.forEach((lost) => lost.add(character));
}

/** Encode a string to Windows-1252 bytes (one byte per UTF-16 code unit). */
export function encodeWindows1252(value: string): Uint8Array {
  const out = new Uint8Array(value.length);
  for(let i = 0; i < value.length; i++){
    const code = value.charCodeAt(i);
    // ASCII and most of Latin-1 map to themselves; only look up the rest.
    if(code < 0x80 || (code >= 0xA0 && code <= 0xFF)){
      out[i] = code;
      continue;
    }
    out[i] = windows1252Byte(code);
    if(collectors.size && !CHAR_TO_BYTE.has(code)) reportLost(value, i);
  }
  return out;
}
