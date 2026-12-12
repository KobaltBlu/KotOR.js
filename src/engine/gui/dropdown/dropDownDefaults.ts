/**
 * What a drop-down looks like when its .gui struct leaves a part out.
 *
 * Neither game ships a drop-down, so the defaults are each game's own option
 * menu parts: the button border (K1's boxline art, TSL's rounded green
 * frame), the button text, the description list's frame and its scrollbar.
 * Everything here is pure data read from the struct, so it can be tested
 * without a renderer, and nothing is written back into the struct (a file
 * opened in Forge and saved again stays as it was authored).
 *
 * @file dropDownDefaults.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import type { GFFStruct } from "@core/resource/GFFStruct";

export interface DropDownRgb { r: number; g: number; b: number }

/** A BORDER-style nest (BORDER, HILIGHT, SELECTED, LISTBORDER). */
export interface DropDownBorderSpec {
  corner: string;
  edge: string;
  fill: string;
  fillStyle: number;
  dimension: number;
  innerOffset: number;
  innerOffsetY: number;
  color: DropDownRgb;
  pulsing: number;
}

export interface DropDownTextSpec {
  font: string;
  alignment: number;
  color: DropDownRgb;
}

/** The popup's scrollbar parts (a SCROLLBAR struct is built from these when the file has none). */
export interface DropDownScrollbarSpec {
  width: number;
  border: DropDownBorderSpec;
  arrow: string;
  thumb: string;
}

/** The caret. An empty image means the generated chevron. */
export interface DropDownCaretSpec {
  image: string;
  /** 0 = sized from the control's height. */
  width: number;
  height: number;
  /** Null follows the text (the highlight colour on hover). */
  color: DropDownRgb | null;
  /** Degrees, counter-clockwise. */
  rotate: number;
  /** 1 flips horizontally, 2 vertically, 3 both. */
  flipStyle: number;
}

/** Everything the drop-down draws with, defaults filled in. */
export interface DropDownChrome {
  border: DropDownBorderSpec;
  highlight: DropDownBorderSpec;
  /** Open, or held down. */
  selected: DropDownBorderSpec;
  /** The open list's frame. */
  listBorder: DropDownBorderSpec;
  /** Solid colour under the list, so nothing behind it shows through; null when LISTBORDER has its own fill. */
  listBackground: { color: DropDownRgb; opacity: number } | null;
  text: DropDownTextSpec;
  scrollbar: DropDownScrollbarSpec;
  caret: DropDownCaretSpec;
  maxRows: number;
}

/** Rows shown before the list scrolls. */
export const DROP_DOWN_DEFAULT_ROWS = 8;
/** Under the list: near black, nearly opaque, so the menu art barely shows through. */
const LIST_BACKGROUND = { color: { r: 0.02, g: 0.03, b: 0.04 }, opacity: 0.92 };

const border = (spec: Partial<DropDownBorderSpec>): DropDownBorderSpec => ({
  corner: '', edge: '', fill: '', fillStyle: 2, dimension: 0, innerOffset: 0, innerOffsetY: 0,
  color: { r: 1, g: 1, b: 1 }, pulsing: 0, ...spec,
});

const TEXT_ALIGNMENT = GUIControlAlignment.HorizontalLeft | GUIControlAlignment.VerticalCenter;

interface GameDefaults {
  border: DropDownBorderSpec;
  highlight: DropDownBorderSpec;
  listBorder: DropDownBorderSpec;
  text: DropDownTextSpec;
  scrollbar: DropDownScrollbarSpec;
}

/** The options menus' buttons, description list frame and scrollbar, per game. */
export const DROP_DOWN_GAME_DEFAULTS: Record<'kotor' | 'tsl', GameDefaults> = {
  kotor: {
    border: border({ corner: 'boxline1', edge: 'boxline2', dimension: 6, innerOffset: 9, innerOffsetY: 9, color: { r: 0.961, g: 1, b: 0.961 } }),
    highlight: border({ corner: 'boxline3', edge: 'boxline4', dimension: 6, innerOffset: 9, innerOffsetY: 9, color: { r: 0.93, g: 1, b: 0.93 } }),
    listBorder: border({ corner: 'boxline1', edge: 'boxline2', dimension: 6, innerOffset: 3, innerOffsetY: 3, color: { r: 0.961, g: 1, b: 0.961 } }),
    text: { font: 'dialogfont16x16', alignment: TEXT_ALIGNMENT, color: { r: 0, g: 0.659, b: 0.98 } },
    scrollbar: {
      width: 16,
      border: border({ corner: 'border2', edge: 'border1', dimension: 4, color: { r: 0.98, g: 1, b: 0.98 } }),
      arrow: 'uparrow',
      thumb: 'bluefill',
    },
  },
  tsl: {
    border: border({ corner: 'uibit_brdr_16wc', edge: 'uibit_brdr_16we', dimension: 16, innerOffset: 9, color: { r: 0.051, g: 0.349, b: 0.271 } }),
    highlight: border({ corner: 'uibit_brdr_16wc', edge: 'uibit_brdr_16we', dimension: 16, innerOffset: 9, color: { r: 0.8, g: 0.8, b: 0.698 } }),
    listBorder: border({ corner: 'uibit_brdr_16wct', edge: 'uibit_brdr_16wet', fill: 'uibit_fill_2wt', dimension: 16, innerOffset: 4, color: { r: 0.051, g: 0.349, b: 0.271 } }),
    text: { font: 'dialogfont16x16', alignment: TEXT_ALIGNMENT, color: { r: 0.102, g: 0.698, b: 0.549 } },
    scrollbar: {
      width: 16,
      border: border({ corner: 'uibit_brdr_16gc', edge: 'uibit_brdr_16ge', dimension: 4, color: { r: 0.98, g: 1, b: 0.98 } }),
      arrow: 'uibit_uparrowg',
      thumb: 'uibit_fill_16g',
    },
  },
};

export function dropDownGameKey(gameKey: GameEngineType | string | undefined): 'kotor' | 'tsl' {
  return gameKey === GameEngineType.TSL || gameKey === 'TSL' ? 'tsl' : 'kotor';
}

function nest(struct: GFFStruct | undefined, label: string): GFFStruct | undefined {
  return struct?.getFieldByLabel?.(label)?.getChildStructs?.()?.[0];
}

function value<T>(struct: GFFStruct | undefined, label: string): T | undefined {
  const field = struct?.getFieldByLabel?.(label);
  return field ? field.getValue() as T : undefined;
}

function vector(struct: GFFStruct | undefined, label: string): DropDownRgb | undefined {
  const field = struct?.getFieldByLabel?.(label);
  const v = field?.getVector?.() ?? field?.getValue?.();
  if(!v || typeof v.x !== 'number') return undefined;
  return { r: v.x, g: v.y, b: v.z };
}

/** White is how an untouched nest reads (and the engine ignores it as a tint). */
function isTint(color: DropDownRgb | undefined): color is DropDownRgb {
  return !!color && color.r * color.g * color.b < 1 && color.r >= 0 && color.g >= 0 && color.b >= 0;
}

/** True when the nest names no art at all, so the default art stands in. */
export function isEmptyBorderNest(struct: GFFStruct | undefined): boolean {
  if(!struct) return true;
  return !value<string>(struct, 'CORNER') && !value<string>(struct, 'EDGE') && !value<string>(struct, 'FILL');
}

/**
 * A border nest with `fallback` filling what it leaves out. A nest with art
 * is used as authored. An empty one takes the fallback's art, and keeps any
 * colour, dimension or inner offset it sets (zero and white mean unset).
 */
export function resolveBorderNest(struct: GFFStruct | undefined, fallback: DropDownBorderSpec): DropDownBorderSpec {
  if(!struct) return { ...fallback, color: { ...fallback.color } };
  const color = vector(struct, 'COLOR');
  const innerOffset = value<number>(struct, 'INNEROFFSET') ?? 0;
  const innerOffsetY = struct.getFieldByLabel?.('INNEROFFSETY') ? (value<number>(struct, 'INNEROFFSETY') ?? 0) : innerOffset;
  if(!isEmptyBorderNest(struct)){
    return {
      corner: value<string>(struct, 'CORNER') ?? '',
      edge: value<string>(struct, 'EDGE') ?? '',
      fill: value<string>(struct, 'FILL') ?? '',
      fillStyle: value<number>(struct, 'FILLSTYLE') ?? 0,
      dimension: value<number>(struct, 'DIMENSION') ?? 0,
      innerOffset,
      innerOffsetY,
      color: isTint(color) ? color : { r: 1, g: 1, b: 1 },
      pulsing: value<number>(struct, 'PULSING') ?? 0,
    };
  }
  const dimension = value<number>(struct, 'DIMENSION') ?? 0;
  return {
    ...fallback,
    dimension: dimension > 0 ? dimension : fallback.dimension,
    innerOffset: innerOffset > 0 ? innerOffset : fallback.innerOffset,
    innerOffsetY: innerOffsetY > 0 ? innerOffsetY : (innerOffset > 0 ? innerOffset : fallback.innerOffsetY),
    color: isTint(color) ? color : { ...fallback.color },
    pulsing: value<number>(struct, 'PULSING') || fallback.pulsing,
  };
}

/**
 * TEXT with the game's button font, colour and a left-aligned value where it
 * leaves them out (white, the schema's untouched colour, counts as unset).
 */
export function resolveTextNest(struct: GFFStruct | undefined, fallback: DropDownTextSpec): DropDownTextSpec {
  const font = value<string>(struct, 'FONT');
  const color = vector(struct, 'COLOR');
  const alignment = value<number>(struct, 'ALIGNMENT');
  return {
    font: font || fallback.font,
    alignment: struct?.getFieldByLabel?.('ALIGNMENT') && alignment ? alignment : fallback.alignment,
    color: color && color.r >= 0 && !(color.r === 1 && color.g === 1 && color.b === 1) ? color : { ...fallback.color },
  };
}

function resolveCaret(struct: GFFStruct | undefined): DropDownCaretSpec {
  const color = vector(struct, 'COLOR');
  return {
    image: value<string>(struct, 'IMAGE') || '',
    width: Math.max(0, value<number>(struct, 'WIDTH') ?? 0),
    height: Math.max(0, value<number>(struct, 'HEIGHT') ?? 0),
    color: color && color.r >= 0 ? color : null,
    rotate: Number(value<number>(struct, 'ROTATE')) || 0,
    flipStyle: (value<number>(struct, 'FLIPSTYLE') ?? 0) | 0,
  };
}

/** Everything a drop-down struct draws with, per game, without changing the struct. */
export function resolveDropDownChrome(control: GFFStruct | undefined, gameKey: GameEngineType | string | undefined): DropDownChrome {
  const game = DROP_DOWN_GAME_DEFAULTS[dropDownGameKey(gameKey)];
  const borderSpec = resolveBorderNest(nest(control, 'BORDER'), game.border);
  const highlight = resolveBorderNest(nest(control, 'HILIGHT'), game.highlight);
  const selectedNest = nest(control, 'SELECTED');
  const selected = isEmptyBorderNest(selectedNest) ? { ...highlight, color: { ...highlight.color } } : resolveBorderNest(selectedNest, highlight);
  const listNest = nest(control, 'LISTBORDER');
  // An authored BORDER is the list's frame too; otherwise the game's list frame.
  const listFallback = isEmptyBorderNest(nest(control, 'BORDER')) ? game.listBorder : { ...borderSpec, fill: '', innerOffset: 3, innerOffsetY: 3 };
  const listBorder = resolveBorderNest(listNest, listFallback);
  const maxRows = value<number>(control, 'MAXROWS') ?? 0;
  return {
    border: borderSpec,
    highlight,
    selected,
    listBorder,
    listBackground: listNest && value<string>(listNest, 'FILL') ? null : { color: { ...LIST_BACKGROUND.color }, opacity: LIST_BACKGROUND.opacity },
    text: resolveTextNest(nest(control, 'TEXT'), game.text),
    scrollbar: { ...game.scrollbar, border: { ...game.scrollbar.border } },
    caret: resolveCaret(nest(control, 'CARET')),
    maxRows: maxRows > 0 ? maxRows : DROP_DOWN_DEFAULT_ROWS,
  };
}
