import { detectPadFamily } from "@engine/controls/gamepadGlyphs";

/**
 * Which raw button index a pad sends each game button on.
 *
 * The game reads buttons by "slot", the browser's standard layout read by
 * label: slot 0 confirms (A), 1 cancels (B), 2 is X, 3 is Y, 4-11 are the
 * shoulders, triggers, -/+ and stick clicks, 12-15 the D-pad and 16 Home.
 *
 * - Standard pads send slot N on button N, except Switch-style ones: the
 *   browser lays those out by position (bottom face button first, which is
 *   B on a Switch pad), so A and B, and X and Y, swap places.
 * - Switch-style pads with no standard mapping send the order their own
 *   controller reports: Y, B, A, X, L, R, ZL, ZR, -, +, LS, RS, Home,
 *   Capture. Their D-pad comes in on a hat axis (see DpadReader.ts).
 * - Any other pad is read as if it were standard.
 *
 * @file padLayout.ts
 */

/** Number of slots: standard buttons 0-15 plus Home (16). */
export const PAD_SLOT_COUNT = 17;

const IDENTITY = Array.from({ length: PAD_SLOT_COUNT }, (_, i) => i);

/** Standard-mapped Switch-style pad: swap A/B and X/Y. */
const NINTENDO_STANDARD = [1, 0, 3, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16];

/** Switch-style pad without a standard mapping (no D-pad buttons; Home on 12). */
const NINTENDO_RAW = [2, 1, 3, 0, 4, 5, 6, 7, 8, 9, 10, 11, -1, -1, -1, -1, 12];

export type PadLayoutKind = 'standard' | 'nintendo-standard' | 'nintendo-raw';

export interface PadLayout {
  kind: PadLayoutKind;
  /** Raw button index for each slot, or -1 when the pad has no such button. */
  slots: number[];
}

/** The button layout of a pad, from its id, mapping and button count. */
export function padLayout(pad: Pick<Gamepad, 'id' | 'mapping'> & { buttons: ArrayLike<unknown> }): PadLayout {
  if(detectPadFamily(pad.id) === 'nintendo'){
    if(pad.mapping === 'standard') return { kind: 'nintendo-standard', slots: NINTENDO_STANDARD };
    if(pad.buttons.length >= 12) return { kind: 'nintendo-raw', slots: NINTENDO_RAW };
  }
  return { kind: 'standard', slots: IDENTITY };
}

/** Raw button index → slot, the reverse of `layout.slots`. */
export function slotOfButton(layout: PadLayout, rawIndex: number): number {
  return layout.slots.indexOf(rawIndex);
}

/** Short text for the debug panel. */
export function describePadLayout(layout: PadLayout): string {
  switch(layout.kind){
    case 'nintendo-standard': return 'Switch-style (A/B and X/Y swapped from standard)';
    case 'nintendo-raw': return 'Switch-style, raw order Y B A X L R ZL ZR - + LS RS Home Capture';
    default: return 'standard';
  }
}
