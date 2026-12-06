/**
 * On-screen keyboard: the key pages, focus movement between keys, and the
 * text rules for each key press. Nothing here draws; MenuVirtualKeyboard
 * builds controls from these rows.
 *
 * Only characters the edit box's font can draw get a key. The font is
 * indexed by byte, so keys are limited to ASCII and Latin-1 (160-255),
 * where a character's code is its glyph index.
 *
 * @file virtualKeyboardLayout.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export type VkPage = 'letters' | 'symbols' | 'accents';

export type VkAction = 'char' | 'shift' | 'backspace' | 'space' | 'done' | 'page';

export interface VkKey {
  action: VkAction;
  /** Lower-case (or only) character for a 'char' key. */
  char?: string;
  /** Page a 'page' key switches to. */
  page?: VkPage;
  /** Label for a key that is not a character. */
  label?: string;
  /** Width in key units. */
  width: number;
}

/** Characters a font can draw, by character code. */
export type VkCharFilter = (code: number) => boolean;

const DIGITS = '1234567890';
const LETTER_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
// The last row of each page leaves room for shift and backspace.
const SYMBOL_ROWS = ['-\'.,!?&():', ';"/@#$%+=*', '_<>[]{}~'];
const ACCENT_ROWS = ['àáâäåæçèéê', 'ëìíîïñòóôö', 'øùúûüýß'];

/** Key units in the widest row. */
export const VK_ROW_UNITS = 10;

/** A code the font draws at its own index: printable ASCII or Latin-1. */
export function isGlyphIndexCode(code: number): boolean {
  return (code >= 33 && code <= 126) || (code >= 161 && code <= 255);
}

/** Upper case of `ch` when it is still a single glyph-index character, else `ch`. */
export function vkUpper(ch: string): string {
  const up = ch.toUpperCase();
  return up.length === 1 && isGlyphIndexCode(up.charCodeAt(0)) ? up : ch;
}

/** The character a 'char' key types, with shift applied. */
export function vkKeyChar(key: VkKey, shift: boolean): string {
  if(key.action !== 'char' || !key.char) return '';
  return shift ? vkUpper(key.char) : key.char;
}

/** Key can be typed on this font, in both cases where it has an upper case. */
function keyFits(ch: string, supports: VkCharFilter): boolean {
  const code = ch.charCodeAt(0);
  if(!isGlyphIndexCode(code) || !supports(code)) return false;
  const up = vkUpper(ch);
  return up === ch || supports(up.charCodeAt(0));
}

function charRow(chars: string, supports: VkCharFilter): VkKey[] {
  const row: VkKey[] = [];
  for(const ch of chars){
    if(keyFits(ch, supports)) row.push({ action: 'char', char: ch, width: 1 });
  }
  return row;
}

/** True when a page has at least one character key on this font. */
export function vkPageAvailable(page: VkPage, supports: VkCharFilter): boolean {
  const rows = page === 'letters' ? [DIGITS, ...LETTER_ROWS] : page === 'symbols' ? SYMBOL_ROWS : ACCENT_ROWS;
  return rows.some((r) => charRow(r, supports).length > 0);
}

/**
 * Rows of a page, top to bottom. The last row is always the control row:
 * page switches, space and done. Rows with no keys the font can draw are
 * left out.
 */
export function vkRows(page: VkPage, supports: VkCharFilter): VkKey[][] {
  const rows: VkKey[][] = [];
  const shiftable = page !== 'symbols';

  if(page === 'letters'){
    rows.push(charRow(DIGITS, supports));
    rows.push(charRow(LETTER_ROWS[0], supports));
    rows.push(charRow(LETTER_ROWS[1], supports));
    rows.push(charRow(LETTER_ROWS[2], supports));
  }else{
    const source = page === 'symbols' ? SYMBOL_ROWS : ACCENT_ROWS;
    for(const chars of source) rows.push(charRow(chars, supports));
  }

  // Shift and backspace sit at either end of the last character row.
  const last = rows[rows.length - 1];
  if(shiftable) last.unshift({ action: 'shift', label: 'Aa', width: 1.5 });
  last.push({ action: 'backspace', label: 'Del', width: 1.5 });

  const control: VkKey[] = [];
  if(page !== 'letters') control.push({ action: 'page', page: 'letters', label: 'ABC', width: 1.5 });
  if(page !== 'symbols' && vkPageAvailable('symbols', supports)){
    control.push({ action: 'page', page: 'symbols', label: '?!#', width: 1.5 });
  }
  if(page !== 'accents' && vkPageAvailable('accents', supports)){
    control.push({ action: 'page', page: 'accents', label: 'àé', width: 1.5 });
  }
  control.push({ action: 'space', label: 'Space', width: 4 });
  control.push({ action: 'done', label: 'Done', width: 2 });
  rows.push(control);

  return rows.filter((row) => row.length > 0);
}

/** Width of a row in key units. */
export function vkRowWidth(row: VkKey[]): number {
  return row.reduce((sum, key) => sum + key.width, 0);
}

/** Centre of key `col` in its row, in key units from the keyboard's left edge (rows are centred). */
export function vkKeyCentre(row: VkKey[], col: number): number {
  let x = (VK_ROW_UNITS - vkRowWidth(row)) / 2;
  for(let i = 0; i < col; i++) x += row[i].width;
  return x + row[col].width / 2;
}

export interface VkFocus { row: number; col: number; }

/**
 * Focus after a d-pad press. Left and right wrap within the row; up and
 * down wrap between the top and bottom rows and land on the key nearest
 * the same spot.
 */
export function vkNavigate(rows: VkKey[][], focus: VkFocus, dir: 'up' | 'down' | 'left' | 'right'): VkFocus {
  if(!rows.length) return focus;
  const row = Math.min(Math.max(focus.row, 0), rows.length - 1);
  const col = Math.min(Math.max(focus.col, 0), rows[row].length - 1);
  if(dir === 'left' || dir === 'right'){
    const n = rows[row].length;
    const step = dir === 'left' ? -1 : 1;
    return { row, col: ((col + step) % n + n) % n };
  }
  const nextRow = ((row + (dir === 'up' ? -1 : 1)) % rows.length + rows.length) % rows.length;
  // Ties follow the QWERTY stagger: down leans right, up leans left.
  const lean = dir === 'down' ? 0.01 : -0.01;
  return { row: nextRow, col: vkNearestCol(rows[nextRow], vkKeyCentre(rows[row], col) + lean) };
}

/** Key in `row` whose centre is nearest `x`. */
export function vkNearestCol(row: VkKey[], x: number): number {
  let best = 0;
  let bestDist = Infinity;
  for(let i = 0; i < row.length; i++){
    const d = Math.abs(vkKeyCentre(row, i) - x);
    if(d < bestDist){
      best = i;
      bestDist = d;
    }
  }
  return best;
}

/** Where focus starts on a page: the first character key. */
export function vkInitialFocus(rows: VkKey[][]): VkFocus {
  for(let r = 0; r < rows.length; r++){
    const c = rows[r].findIndex((k) => k.action === 'char');
    if(c >= 0) return { row: r, col: c };
  }
  return { row: 0, col: 0 };
}

export interface VkTextState {
  text: string;
  maxLength: number;
  /** The next character starts a new text (set after a random name). */
  replaceNext?: boolean;
}

export type VkTypeResult = { text: string; full?: boolean };

/**
 * Text after typing `ch`. A space cannot start the text, and a full box
 * keeps its text and reports `full`.
 */
export function vkType(state: VkTextState, ch: string): VkTypeResult {
  const base = state.replaceNext ? '' : state.text;
  if(ch === ' ' && base.length === 0) return { text: base };
  if(base.length >= state.maxLength) return { text: state.text, full: true };
  return { text: base + ch };
}

/** Text after a backspace: one character off the end. */
export function vkBackspace(state: VkTextState): string {
  return state.text.slice(0, -1);
}
