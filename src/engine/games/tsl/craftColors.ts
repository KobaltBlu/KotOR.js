import { TSL_TEXT_PALETTE, type GUIRGB } from "@engine/gui/guiTextPalette";

/** Text colours the lab station and the workbench set in code. */

/** The filter in use. */
export const CRAFT_FILTER_PICKED: GUIRGB = TSL_TEXT_PALETTE.highlight;
/** The other filters. */
export const CRAFT_FILTER: GUIRGB = Object.freeze({ r: 0, g: 0.66, b: 0.98 });
/** The skill line of a recipe the character is not skilled enough for. */
export const CRAFT_SKILL_TOO_LOW: GUIRGB = Object.freeze({ r: 0.74, g: 0.11, b: 0 });
