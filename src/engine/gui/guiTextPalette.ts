import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";

export type GUIRGB = { readonly r: number; readonly g: number; readonly b: number };

/** The text colours the menus set in code (rather than from their GUI files), per game. */
export interface GUITextPalette {
  /** Ordinary text: unselected tabs and filters, list entries, button labels. */
  readonly standard: GUIRGB;
  /** The selected tab or filter, and hover highlights. */
  readonly highlight: GUIRGB;
  /** The border of an enabled Select / Add button on the feat and power pickers. */
  readonly selectBorder: GUIRGB;
  /** Text of something that can't be changed or used. */
  readonly disabled: GUIRGB;
  /** Text of a button or label that is switched off. */
  readonly switchedOff: GUIRGB;
}

/** The border of something that can't be changed or used, in both games. */
export const DISABLED_BORDER: GUIRGB = Object.freeze({ r: 0.35, g: 0.35, b: 0.35 });

/** TSL: a key given a new binding, or an item new to the inventory. */
export const TSL_CHANGED_COLOR: GUIRGB = Object.freeze({ r: 0.95, g: 0.66, b: 0.3 });

/** KotOR: blue text, yellow highlight. */
export const K1_TEXT_PALETTE: GUITextPalette = Object.freeze({
  standard: Object.freeze({ r: 0, g: 0.658824, b: 0.980392 }),
  highlight: Object.freeze({ r: 0.980392, g: 1, b: 0 }),
  selectBorder: Object.freeze({ r: 0.980392, g: 1, b: 0 }),
  disabled: Object.freeze({ r: 0, g: 0.33, b: 0.49 }),
  switchedOff: Object.freeze({ r: 0, g: 0.33, b: 0.49 }),
});

/** TSL: teal text, pale khaki highlight, dark teal select border. */
export const TSL_TEXT_PALETTE: GUITextPalette = Object.freeze({
  standard: Object.freeze({ r: 0.1, g: 0.7, b: 0.55 }),
  highlight: Object.freeze({ r: 0.7, g: 0.7, b: 0.6 }),
  selectBorder: Object.freeze({ r: 0.05, g: 0.35, b: 0.27 }),
  disabled: Object.freeze({ r: 0.4, g: 0.4, b: 0.3 }),
  switchedOff: Object.freeze({ r: 0.13, g: 0.9, b: 0.7 }),
});

/** The text palette of `gameKey` (the running game by default). */
export function guiTextPalette(gameKey: unknown = GameState.GameKey): GUITextPalette {
  return gameKey === GameEngineType.TSL || gameKey === "TSL" ? TSL_TEXT_PALETTE : K1_TEXT_PALETTE;
}

/** A colour as the r, g, b arguments of setTextColor / setBorderColor / setRGB. */
export function rgbArgs(c: GUIRGB): [number, number, number] {
  return [c.r, c.g, c.b];
}
