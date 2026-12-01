import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";

export type GuiRGB = { readonly r: number; readonly g: number; readonly b: number };

/** The text colours the menus set in code (rather than from their GUI files), per game. */
export interface GuiTextPalette {
  /** Ordinary text: unselected tabs and filters, list entries, button labels. */
  readonly standard: GuiRGB;
  /** The selected tab or filter, and hover highlights. */
  readonly highlight: GuiRGB;
  /** The border of an enabled Select / Add button on the feat and power pickers. */
  readonly selectBorder: GuiRGB;
}

/** KotOR: blue text, yellow highlight. */
export const K1_TEXT_PALETTE: GuiTextPalette = Object.freeze({
  standard: Object.freeze({ r: 0, g: 0.658824, b: 0.980392 }),
  highlight: Object.freeze({ r: 0.980392, g: 1, b: 0 }),
  selectBorder: Object.freeze({ r: 0.980392, g: 1, b: 0 }),
});

/** TSL: teal text, pale khaki highlight, dark teal select border. */
export const TSL_TEXT_PALETTE: GuiTextPalette = Object.freeze({
  standard: Object.freeze({ r: 0.1, g: 0.7, b: 0.55 }),
  highlight: Object.freeze({ r: 0.7, g: 0.7, b: 0.6 }),
  selectBorder: Object.freeze({ r: 0.05, g: 0.35, b: 0.27 }),
});

/** The text palette of `gameKey` (the running game by default). */
export function guiTextPalette(gameKey: unknown = GameState.GameKey): GuiTextPalette {
  return gameKey === GameEngineType.TSL || gameKey === "TSL" ? TSL_TEXT_PALETTE : K1_TEXT_PALETTE;
}

/** A colour as the r, g, b arguments of setTextColor / setBorderColor / setRGB. */
export function rgbArgs(c: GuiRGB): [number, number, number] {
  return [c.r, c.g, c.b];
}
