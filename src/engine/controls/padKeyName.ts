import { glyphName, type PadButton, type PadFamily } from "@engine/controls/gamepad-glyphs";

/**
 * Names pad buttons in game text: a key token such as <Pause> reads as the
 * pad button bound to that action while the pad is the active input.
 *
 * @file padKeyName.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** GamePad input labels to on-screen button names. */
const PAD_BUTTON_BY_LABEL: Record<string, PadButton> = {
  A: 'a', B: 'b', X: 'x', Y: 'y',
  BACK: 'back', START: 'start',
  D_UP: 'dpad_up', D_DOWN: 'dpad_down', D_LEFT: 'dpad_left', D_RIGHT: 'dpad_right',
  BUMPER_LEFT: 'lb', BUMPER_RIGHT: 'rb',
  TRIGGER_LEFT: 'lt', TRIGGER_RIGHT: 'rt',
  L_STICK: 'ls', R_STICK: 'rs',
};

/** The family to name pad buttons in, while the pad is the active input; undefined otherwise. */
let activeFamily: PadFamily | undefined;
/** The active pad's id, for names that differ between models of a family. */
let activePadId: string | undefined;

export function setPadTextFamily(family: PadFamily | undefined, padId?: string): void {
  activeFamily = family;
  activePadId = family ? padId : undefined;
}

export function getPadTextFamily(): PadFamily | undefined {
  return activeFamily;
}

/** The button name for a pad input, or undefined when the input is not a pad button. */
export function padKeyName(input: { label?: string } | undefined, family: PadFamily, padId?: string): string | undefined {
  const button = input?.label ? PAD_BUTTON_BY_LABEL[input.label] : undefined;
  return button ? glyphName(button, family, padId) : undefined;
}

/** What a key token reads as: the bound pad button while the pad is in use, else the key. */
export function keyTokenText(keymap: { character: string; gamepadInput?: { label?: string } }): string {
  const family = activeFamily;
  return (family && padKeyName(keymap.gamepadInput, family, activePadId)) || keymap.character;
}
