/**
 * Text finds its symbol at the byte the game file holds.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { decodeWindows1252 } from '@core/binary/windows1252';
import { GUIFont } from '@engine/gui/GUIFont';

const coords = Array.from({ length: 256 }, () => ({ x: 0, y: 0, z: 0 }));
const font = new GUIFont({
  image: { width: 256, height: 256 },
  txi: { fontheight: 0.1, baselineheight: 0.1, spacingr: 0, spacingb: 0, texturewidth: 1, numchars: 256, upperleftcoords: coords, lowerrightcoords: coords },
} as any);

describe('GUIFont symbols', () => {
  it('uses the byte of every character a talk table can hold', () => {
    const bytes = Uint8Array.from({ length: 255 }, (_, i) => i + 1);
    const chars = font.getWordChars(decodeWindows1252(bytes));
    expect(chars.map((c) => font.chars.indexOf(c))).toEqual(Array.from(bytes));
  });

  it('still falls back to the last symbol for a character no game file can hold', () => {
    expect(font.chars.indexOf(font.getChar(0x4E00))).toBe(255);
  });
});
