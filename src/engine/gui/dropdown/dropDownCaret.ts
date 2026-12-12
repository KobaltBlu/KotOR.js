/**
 * The drop-down's caret: its size, and the generated chevron as two bars.
 *
 * The chevron is drawn from flat quads rather than a bitmap, so it stays
 * sharp at any GUI scale (the games' 16px scrollbar arrows blur when scaled).
 * A .gui file can swap it for an image with the CARET struct.
 *
 * @file dropDownCaret.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type { DropDownCaretSpec } from "@engine/gui/dropdown/dropDownDefaults";

/** Smallest and largest generated caret, in GUI pixels at scale 1. */
export const CARET_MIN = 6;
export const CARET_MAX = 16;
/** Space between the value text and the caret. */
export const CARET_GAP = 6;

/** The caret's box: from CARET's WIDTH and HEIGHT, else 40% of the control's inner height. */
export function caretSize(innerHeight: number, caret: Pick<DropDownCaretSpec, 'width' | 'height' | 'image'>): { width: number; height: number } {
  const side = Math.max(CARET_MIN, Math.min(CARET_MAX, Math.round(innerHeight * 0.4)));
  // A chevron is wider than it is tall; an image keeps its square box.
  const width = caret.width > 0 ? caret.width : side;
  const height = caret.height > 0 ? caret.height : (caret.image ? side : Math.max(3, Math.ceil(side * 0.55)));
  return { width, height };
}

export interface CaretBar {
  /** Centre, in the caret's own space (y up, origin at the box centre). */
  x: number;
  y: number;
  length: number;
  thickness: number;
  /** Radians, counter-clockwise from +x. */
  angle: number;
}

/**
 * The two bars of a downward chevron filling a `width` × `height` box. Each
 * runs from a top corner to the bottom middle, overrunning by half its
 * thickness so the tip closes.
 */
export function chevronBars(width: number, height: number): CaretBar[] {
  const thickness = Math.max(1.5, Math.min(width, height * 2) * 0.17);
  const halfW = width / 2;
  const halfH = height / 2;
  // Inset by half the thickness so the bars' ends stay inside the box.
  const inset = thickness / 2;
  const top = halfH - inset;
  const bottom = -halfH + inset;
  const side = halfW - inset;
  const bar = (x0: number, y0: number, x1: number, y1: number): CaretBar => {
    const dx = x1 - x0, dy = y1 - y0;
    return {
      x: (x0 + x1) / 2,
      y: (y0 + y1) / 2,
      length: Math.hypot(dx, dy) + thickness / 2,
      thickness,
      angle: Math.atan2(dy, dx),
    };
  };
  return [bar(-side, top, 0, bottom), bar(0, bottom, side, top)];
}
