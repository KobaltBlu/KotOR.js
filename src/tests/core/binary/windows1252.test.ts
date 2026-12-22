/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import {
  decodeWindows1252,
  encodeWindows1252,
  windows1252Byte,
  windows1252Char,
  WINDOWS1252_REPLACEMENT,
} from '@core/binary/windows1252';

const ALL_BYTES = Uint8Array.from({ length: 256 }, (_, i) => i);

describe('Windows1252', () => {
  it('round-trips every byte value', () => {
    expect(Array.from(encodeWindows1252(decodeWindows1252(ALL_BYTES)))).toEqual(Array.from(ALL_BYTES));
  });

  it('decodes one character per byte', () => {
    expect(decodeWindows1252(ALL_BYTES).length).toBe(256);
  });

  it('maps ASCII and 0xA0-0xFF to the same code points', () => {
    for (let b = 0; b < 0x80; b++) expect(windows1252Char(b).charCodeAt(0)).toBe(b);
    for (let b = 0xA0; b <= 0xFF; b++) expect(windows1252Char(b).charCodeAt(0)).toBe(b);
  });

  it('maps the 0x80-0x9F block to typographic characters', () => {
    expect(windows1252Char(0x80)).toBe('€'); // euro sign
    expect(windows1252Char(0x85)).toBe('…'); // ellipsis
    expect(windows1252Char(0x91)).toBe('‘');
    expect(windows1252Char(0x92)).toBe('’'); // right single quote
    expect(windows1252Char(0x93)).toBe('“');
    expect(windows1252Char(0x94)).toBe('”');
    expect(windows1252Char(0x96)).toBe('–'); // en dash
    expect(windows1252Char(0x97)).toBe('—'); // em dash
  });

  it('keeps the five undefined bytes as their C1 control code points', () => {
    for (const b of [0x81, 0x8D, 0x8F, 0x90, 0x9D]) {
      expect(windows1252Char(b).charCodeAt(0)).toBe(b);
      expect(windows1252Byte(b)).toBe(b);
    }
  });

  it('encodes typographic characters back to their bytes', () => {
    expect(Array.from(encodeWindows1252('don’t “go”… €5 — café'))).toEqual([
      0x64, 0x6F, 0x6E, 0x92, 0x74, 0x20, 0x93, 0x67, 0x6F, 0x94, 0x85, 0x20, 0x80, 0x35, 0x20, 0x97, 0x20,
      0x63, 0x61, 0x66, 0xE9,
    ]);
  });

  it('replaces characters the code page cannot represent', () => {
    expect(Array.from(encodeWindows1252('a中bĀ'))).toEqual([0x61, WINDOWS1252_REPLACEMENT, 0x62, WINDOWS1252_REPLACEMENT]);
    // C1 controls that Windows-1252 assigns to other characters have no byte.
    expect(windows1252Byte(0x80)).toBe(WINDOWS1252_REPLACEMENT);
    expect(windows1252Byte(0x92)).toBe(WINDOWS1252_REPLACEMENT);
  });

  it('encodes a surrogate pair as two replacement bytes', () => {
    expect(Array.from(encodeWindows1252('\u{1F600}'))).toEqual([WINDOWS1252_REPLACEMENT, WINDOWS1252_REPLACEMENT]);
  });

  it('handles empty input', () => {
    expect(decodeWindows1252(new Uint8Array(0))).toBe('');
    expect(encodeWindows1252('').length).toBe(0);
  });

  it('masks byte arguments to 8 bits', () => {
    expect(windows1252Char(0x141)).toBe('A');
  });
});
