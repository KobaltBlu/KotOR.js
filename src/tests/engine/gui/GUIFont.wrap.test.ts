/**
 * Letter widths, line breaks and line widths, on the letter widths of the
 * games' conversation font (texels on its 512 pixel picture). The font file
 * stores them as rounded fractions of the picture, so a 10 pixel letter reads
 * as 9.9999: cut to whole pixels, more than half the letters came out short.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it } from '@jest/globals';
import { TXI } from '@core/resource/TXI';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GUIControlAlignment } from '@core/enums/gui/GUIControlAlignment';
import { GUIFont } from '@engine/gui/GUIFont';
import { GameState } from '@engine/runtime/GameState';

/** Characters 32 to 126. */
const WIDTHS = [10, 5, 8, 10, 9, 14, 12, 5, 6, 6, 8, 10, 5, 6, 4, 6, 10, 7, 9, 10, 10, 9, 9, 9, 9, 10, 4, 4, 9, 10, 9, 10, 17, 13, 11, 12, 11, 10, 10, 13, 10, 4, 9, 12, 10, 13, 11, 13, 10, 13, 11, 11, 11, 11, 11, 16, 12, 12, 11, 6, 6, 6, 8, 10, 5, 10, 10, 10, 10, 10, 8, 10, 10, 4, 6, 9, 4, 14, 9, 10, 10, 10, 7, 9, 6, 9, 10, 13, 10, 10, 9, 7, 4, 7, 10];
const BUTTON_WIDTH = 16;

function conversationFont(){
  const widths = Array.from({ length: 256 }, (_, i) => WIDTHS[i - 32] ?? (i >= 16 && i < 23 ? BUTTON_WIDTH : 0));
  const txi = [
    'numchars 256', 'fontheight 0.190000', 'baselineheight 0.190000', 'texturewidth 5.120000', 'spacingR 0.0', 'spacingB 0.0',
    'upperleftcoords 256', ...widths.map(() => '0.000000 1.000000 0'),
    'lowerrightcoords 256', ...widths.map((w) => `${(w / 512).toFixed(6)} 0.962891 0`), '',
  ].join('\n');
  return new GUIFont({ txi: new TXI(txi), image: { width: 512, height: 512 } } as any);
}

const font = conversationFont();
const LINE = 'The Republic soldiers were ambushed near the Undercity; only two of them ever came back to us.';
const LEFT = GUIControlAlignment.HorizontalLeft;
const CENTER = GUIControlAlignment.HorizontalCenter;

const wrapped = (text: string, width: number) => {
  font.buildGeometry(null, text, LEFT, width);
  return font.builtLines.map((l) => [String.fromCharCode(...l.chars.map((c) => c.char)), l.width]);
};

describe('GUIFont text layout', () => {
  beforeEach(() => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    (GameState as any).controls = undefined;
  });

  it('draws letters at their exact width', () => {
    const layout = font.buildGeometry(null, 'ooo', LEFT);
    expect(layout.positions[4]).toBeCloseTo(10, 1);
    expect(layout.positions[4]).not.toBe(9);
    expect(layout.positions[16]).toBeCloseTo(20, 1);
    expect(font.height).toBe(19);
  });

  it('measures a sentence without losing a pixel a letter', () => {
    expect(font.getWordWidth(LINE)).toBe(864);
  });

  it('breaks where the games break', () => {
    expect(wrapped(LINE, 300)).toEqual([
      ['The Republic soldiers were', 232],
      ['ambushed near the Undercity; only', 298],
      ['two of them ever came back to', 284],
      ['us.', 21],
    ]);
  });

  it('counts a line exactly as wide as the box as too long', () => {
    const width = font.getWordWidth('two words');
    expect(wrapped('two words', width).length).toBe(2);
    expect(wrapped('two words', width + 1).length).toBe(1);
  });

  it('breaks after a hyphen between letters, and only there', () => {
    expect(wrapped('well-known', 60).map((l) => l[0])).toEqual(['well-', 'known']);
    expect(wrapped('T3-M4 is', 55).map((l) => l[0])).toEqual(['T3-M4', 'is']);
  });

  it('splits a word longer than the box with a hyphen, always moving on', () => {
    expect(wrapped('oooooo', 35)).toEqual([['oo-', 25], ['oo-', 25], ['oo', 19]]);
    expect(wrapped('ooo', 2).map((l) => l[0])).toEqual(['o', 'o', 'o']);
  });

  it('centres on the measured width, half pixels kept', () => {
    const layout = font.buildGeometry(null, 'oo', CENTER, 100);
    expect(layout.positions[0]).toBe((100 - 19) / 2);
  });
});

describe('pad buttons in a text', () => {
  const A = '\x10';
  const x = (layout: { positions: Float32Array }, glyph: number) => layout.positions[glyph * 8];
  const w = (layout: { positions: Float32Array }, glyph: number) => layout.positions[glyph * 8 + 4] - x(layout, glyph);

  it('are drawn white in K1, whatever the text colour', () => {
    (GameState as any).GameKey = GameEngineType.KOTOR;
    const layout = font.buildGeometry(null, `Push ${A} to`, LEFT);
    expect(w(layout, 5)).toBeCloseTo(BUTTON_WIDTH, 1);
    expect(Array.from(layout.white!)).toEqual([0, 0, 0, 0, 0, 1, 0, 0, 0]);
    expect(font.buildGeometry(null, 'Push to', LEFT).white).toBeUndefined();
  });

  it('are left out in TSL without a pad, with the space after them', () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    (GameState as any).controls = { gamePad: { gamePad: undefined } };
    const layout = font.buildGeometry(null, `Push ${A} to`, LEFT);
    expect(w(layout, 5)).toBe(0);
    expect(x(layout, 7)).toBe(x(layout, 5));
  });

  it('show in TSL with a pad among the first eight characters of a line', () => {
    (GameState as any).GameKey = GameEngineType.TSL;
    (GameState as any).controls = { gamePad: { gamePad: {} } };
    expect(w(font.buildGeometry(null, `Push ${A} to`, LEFT), 5)).toBeCloseTo(BUTTON_WIDTH, 1);
    expect(w(font.buildGeometry(null, `Now push ${A} to`, LEFT), 9)).toBe(0);
  });
});
