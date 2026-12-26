/** Bytes per row in the hex grid (classic width). */
export const HEX_BYTES_PER_ROW = 16;

const HEX_U = "0123456789ABCDEF";
const HEX_L = "0123456789abcdef";

export function formatOffset8(offset: number): string {
  return (offset >>> 0).toString(16).toUpperCase().padStart(8, "0");
}

/** How the left offset column is shown in the hex editor. */
export type HexEditorOffsetDisplay = "hex" | "dec";

/** Unsigned byte offset, space-padded (fits uint32 max width). */
export function formatOffsetDecimal(offset: number): string {
  return String(offset >>> 0).padStart(10, " ");
}

export function formatOffsetForDisplay(offset: number, mode: HexEditorOffsetDisplay): string {
  return mode === "dec" ? formatOffsetDecimal(offset) : formatOffset8(offset);
}

export function rowCount(byteLength: number, bytesPerRow: number = HEX_BYTES_PER_ROW): number {
  if (byteLength <= 0) return 0;
  const width = bytesPerRow > 0 ? bytesPerRow : HEX_BYTES_PER_ROW;
  return Math.ceil(byteLength / width);
}

export function rowIndexForOffset(offset: number, bytesPerRow: number = HEX_BYTES_PER_ROW): number {
  const width = bytesPerRow > 0 ? bytesPerRow : HEX_BYTES_PER_ROW;
  return Math.floor((offset >>> 0) / width);
}

export function offsetForRow(rowIndex: number, bytesPerRow: number = HEX_BYTES_PER_ROW): number {
  const width = bytesPerRow > 0 ? bytesPerRow : HEX_BYTES_PER_ROW;
  return rowIndex * width;
}

export function parseHexNibble(c: string): number | null {
  if (!c || c.length !== 1) return null;
  const code = c.charCodeAt(0);
  if (code >= 48 && code <= 57) return code - 48;
  if (code >= 65 && code <= 70) return code - 55;
  if (code >= 97 && code <= 102) return code - 87;
  return null;
}

/** Parse exactly two hex digits into 0–255, or null if invalid. */
export function parseByteHex2(two: string): number | null {
  if (two.length !== 2) return null;
  const hi = parseHexNibble(two[0]!);
  const lo = parseHexNibble(two[1]!);
  if (hi === null || lo === null) return null;
  return (hi << 4) | lo;
}

export function byteToHex2(b: number, uppercase = true): string {
  const x = b & 0xff;
  const alphabet = uppercase ? HEX_U : HEX_L;
  return alphabet[x >> 4] + alphabet[x & 15];
}

export function asciiChar(b: number): string {
  const x = b & 0xff;
  if (x >= 0x20 && x <= 0x7e) return String.fromCharCode(x);
  return ".";
}

/**
 * Parse "Go to offset" input: decimal, `0x` hex, or bare hex (no prefix).
 * Returns unsigned 32-bit offset or null.
 */
export function parseGoToOffset(input: string): number | null {
  const t = input.trim();
  if (!t) return null;
  if (/^0x[0-9a-fA-F]+$/i.test(t)) {
    const n = parseInt(t.slice(2), 16);
    return Number.isFinite(n) && n >= 0 ? n >>> 0 : null;
  }
  if (/^\d+$/.test(t)) {
    const n = parseInt(t, 10);
    return Number.isFinite(n) && n >= 0 ? n >>> 0 : null;
  }
  if (/^[0-9a-fA-F]{1,8}$/i.test(t)) {
    const n = parseInt(t, 16);
    return Number.isFinite(n) ? n >>> 0 : null;
  }
  return null;
}

/**
 * Where a movement key takes the cursor from `offset`, or null when `key` doesn't move it.
 * Arrows stop at the ends of the file; Page Up and Page Down keep the column when they can.
 */
export function moveHexCursor(
  key: string,
  offset: number,
  options: { byteLength: number; bytesPerRow: number; pageRows: number; toFileEnds?: boolean },
): number | null {
  const { byteLength, bytesPerRow, pageRows, toFileEnds } = options;
  const last = byteLength - 1;
  if (last < 0) return null;
  const rowStart = offset - (offset % bytesPerRow);
  const byRows = (rows: number) => {
    const target = offset + rows * bytesPerRow;
    if (target < 0) return offset % bytesPerRow;
    if (target <= last) return target;
    // The last row can be shorter than the column we're in.
    return rowIndexForOffset(last, bytesPerRow) > rowIndexForOffset(offset, bytesPerRow) ? last : offset;
  };
  switch (key) {
    case "ArrowLeft": return Math.max(0, offset - 1);
    case "ArrowRight": return Math.min(last, offset + 1);
    case "ArrowUp": return offset < bytesPerRow ? offset : byRows(-1);
    case "ArrowDown": return byRows(1);
    case "PageUp": return byRows(-pageRows);
    case "PageDown": return byRows(pageRows);
    case "Home": return toFileEnds ? 0 : rowStart;
    case "End": return toFileEnds ? last : Math.min(last, rowStart + bytesPerRow - 1);
    default: return null;
  }
}

/** Bytes as text to copy: hex pairs ("4D 44 4C"), or the characters shown beside them. */
export function bytesToText(bytes: Uint8Array, as: "hex" | "text", uppercase = true): string {
  const parts: string[] = [];
  for (const b of bytes) parts.push(as === "hex" ? byteToHex2(b, uppercase) : asciiChar(b));
  return parts.join(as === "hex" ? " " : "");
}

/** What to look for: text a byte per character, or hex pairs with or without spaces, commas and 0x. Null when it isn't either. */
export function parseSearchBytes(input: string, as: "hex" | "text"): Uint8Array | null {
  if (as === "text") {
    if (!input || /[^\u0000-\u00ff]/.test(input)) return null;
    return Uint8Array.from(input, (ch) => ch.charCodeAt(0));
  }
  const digits = input.replace(/0x/gi, " ").replace(/[\s,]+/g, "");
  if (!digits || digits.length % 2 || /[^0-9a-f]/i.test(digits)) return null;
  return Uint8Array.from(digits.match(/../g)!, (pair) => parseInt(pair, 16));
}

const lowerByte = (b: number): number => (b >= 65 && b <= 90 ? b + 32 : b);

/** The first place at or after `from` (before it, going back) where `needle` is, going round the end of the file. -1 when nowhere. */
export function findBytes(
  bytes: Uint8Array,
  needle: Uint8Array,
  from: number,
  options: { back?: boolean; anyCase?: boolean } = {},
): number {
  const places = bytes.length - needle.length + 1;
  if (!needle.length || places <= 0) return -1;
  const same = options.anyCase
    ? (a: number, b: number) => lowerByte(a) === lowerByte(b)
    : (a: number, b: number) => a === b;
  const step = options.back ? -1 : 1;
  let at = options.back ? (from < 0 ? places - 1 : Math.min(from, places - 1)) : (from >= places ? 0 : Math.max(0, from));
  for (let tried = 0; tried < places; tried++) {
    let i = 0;
    while (i < needle.length && same(bytes[at + i], needle[i])) i++;
    if (i === needle.length) return at;
    at = (at + step + places) % places;
  }
  return -1;
}
