/**
 * Whether the pad is the active input (last used, ahead of mouse and touch).
 * Set by the in-game controls each frame; read by systems whose console
 * behaviour differs from the mouse-driven PC one.
 *
 * @file padActiveInput.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

let padActive = false;
let touchActive = false;

export function setPadInputActive(active: boolean): void {
  padActive = active;
}

export function isPadInputActive(): boolean {
  return padActive;
}

/** Touch is the active input (last used). */
export function setTouchInputActive(active: boolean): void {
  touchActive = active;
}

export function isTouchInputActive(): boolean {
  return touchActive;
}

/** No physical keyboard is in use: the pad or touch is driving the game. */
export function isOnScreenKeyboardWanted(): boolean {
  return padActive || touchActive;
}
