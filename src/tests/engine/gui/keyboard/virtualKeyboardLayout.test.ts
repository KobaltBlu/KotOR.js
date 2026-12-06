/**
 * On-screen keyboard pages, focus movement and typing rules.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import {
  VK_ROW_UNITS,
  isGlyphIndexCode,
  vkBackspace,
  vkInitialFocus,
  vkKeyChar,
  vkKeyCentre,
  vkNavigate,
  vkPageAvailable,
  vkRowWidth,
  vkRows,
  vkType,
  vkUpper,
  type VkKey,
} from '@engine/gui/keyboard/virtualKeyboardLayout';

const all = (code: number) => isGlyphIndexCode(code);
const asciiOnly = (code: number) => code >= 33 && code <= 126;
const chars = (row: VkKey[]) => row.filter((k) => k.action === 'char').map((k) => k.char).join('');

describe('pages', () => {
  it('lays letters out as QWERTY under a digit row, with a control row last', () => {
    const rows = vkRows('letters', all);
    expect(rows.map(chars)).toEqual(['1234567890', 'qwertyuiop', 'asdfghjkl', 'zxcvbnm', '']);
    expect(rows[3][0].action).toBe('shift');
    expect(rows[3][rows[3].length - 1].action).toBe('backspace');
    expect(rows[4].map((k) => k.action)).toEqual(['page', 'page', 'space', 'done']);
  });

  it('keeps every row within the keyboard width', () => {
    for(const page of ['letters', 'symbols', 'accents'] as const){
      for(const row of vkRows(page, all)) expect(vkRowWidth(row)).toBeLessThanOrEqual(VK_ROW_UNITS);
    }
  });

  it('leaves out characters the font cannot draw', () => {
    const noQ = (code: number) => all(code) && code !== 'q'.charCodeAt(0) && code !== 'Q'.charCodeAt(0);
    expect(chars(vkRows('letters', noQ)[1])).toBe('wertyuiop');
  });

  it('drops a letter whose capital the font cannot draw', () => {
    const noCapitalE = (code: number) => all(code) && code !== 'É'.charCodeAt(0);
    expect(chars(vkRows('accents', noCapitalE)[0])).not.toContain('é');
  });

  it('offers no accent page on an ASCII-only font', () => {
    expect(vkPageAvailable('accents', asciiOnly)).toBe(false);
    const control = vkRows('letters', asciiOnly).at(-1)!;
    expect(control.filter((k) => k.action === 'page').map((k) => k.page)).toEqual(['symbols']);
  });

  it('has no shift on the symbol page, and a way back to letters', () => {
    const rows = vkRows('symbols', all);
    expect(rows.flat().some((k) => k.action === 'shift')).toBe(false);
    expect(rows.at(-1)!.some((k) => k.action === 'page' && k.page === 'letters')).toBe(true);
  });
});

describe('characters', () => {
  it('only types ASCII and Latin-1, where the code is the glyph index', () => {
    expect(isGlyphIndexCode('A'.charCodeAt(0))).toBe(true);
    expect(isGlyphIndexCode('é'.charCodeAt(0))).toBe(true);
    expect(isGlyphIndexCode(0x20ac)).toBe(false); // euro sign
    expect(isGlyphIndexCode(0x80)).toBe(false);
  });

  it('keeps a letter whose capital is outside Latin-1', () => {
    expect(vkUpper('ÿ')).toBe('ÿ');
    expect(vkUpper('ß')).toBe('ß');
    expect(vkUpper('é')).toBe('É');
  });

  it('types the capital with shift', () => {
    const key: VkKey = { action: 'char', char: 'a', width: 1 };
    expect(vkKeyChar(key, false)).toBe('a');
    expect(vkKeyChar(key, true)).toBe('A');
  });
});

describe('focus', () => {
  const rows = vkRows('letters', all);

  it('starts on the first character key', () => {
    expect(vkInitialFocus(rows)).toEqual({ row: 0, col: 0 });
  });

  it('wraps left and right within a row', () => {
    expect(vkNavigate(rows, { row: 1, col: 0 }, 'left')).toEqual({ row: 1, col: 9 });
    expect(vkNavigate(rows, { row: 1, col: 9 }, 'right')).toEqual({ row: 1, col: 0 });
  });

  it('moves down to the key below', () => {
    // 'e' sits above 'd' (QWERTY stagger).
    const e = { row: 1, col: 2 };
    const down = vkNavigate(rows, e, 'down');
    expect(rows[down.row][down.col].char).toBe('d');
    const up = vkNavigate(rows, down, 'up');
    expect(rows[up.row][up.col].char).toBe('e');
  });

  it('wraps from the top row to the control row', () => {
    const up = vkNavigate(rows, { row: 0, col: 5 }, 'up');
    expect(up.row).toBe(rows.length - 1);
    expect(rows[up.row][up.col].action).toBe('space');
  });

  it('measures key centres from the keyboard edge, rows centred', () => {
    const top = rows[0];
    expect(vkKeyCentre(top, 0)).toBeCloseTo(0.5);
    const third = rows[2]; // 9 keys: half a key in from each side
    expect(vkKeyCentre(third, 0)).toBeCloseTo(1);
  });
});

describe('typing', () => {
  it('adds a character', () => {
    expect(vkType({ text: 'Reva', maxLength: 16 }, 'n')).toEqual({ text: 'Revan' });
  });

  it('will not start with a space', () => {
    expect(vkType({ text: '', maxLength: 16 }, ' ')).toEqual({ text: '' });
  });

  it('stops at the length limit and says so', () => {
    expect(vkType({ text: 'abcd', maxLength: 4 }, 'e')).toEqual({ text: 'abcd', full: true });
  });

  it('starts over after a random name', () => {
    expect(vkType({ text: 'Dak Varr', maxLength: 16, replaceNext: true }, 'J')).toEqual({ text: 'J' });
    expect(vkType({ text: 'Dak Varr', maxLength: 16, replaceNext: true }, ' ')).toEqual({ text: '' });
  });

  it('deletes one character', () => {
    expect(vkBackspace({ text: 'Revan', maxLength: 16 })).toBe('Reva');
    expect(vkBackspace({ text: '', maxLength: 16 })).toBe('');
  });
});
