import { GameState } from "@engine/runtime/GameState";

/**
 * Reply row text for conversations and computer terminals.
 *
 * The PC games number replies for the 1–9 keys ("1. " … "9. ", then "-. "
 * once no key is left). The Xbox games show the text alone, so while the pad
 * drives the game the numbers are left off.
 *
 * @file dialogReplyText.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Whether the pad (not keyboard, mouse or touch) is driving the game. */
export function replyNumbersHidden(): boolean {
  const controls = GameState.controls;
  return !!controls?.controllerHidesCursor && !controls?.touchInputActive;
}

/** `text` for the reply at `index`, numbered unless `numbered` is false. */
export function replyRowText(index: number, text: string, numbered: boolean = !replyNumbersHidden()): string {
  if(!numbered) return text;
  return (index < 9 ? `${index + 1}. ` : '-. ') + text;
}
