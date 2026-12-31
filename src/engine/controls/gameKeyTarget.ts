/**
 * Whether a key event belongs to the game.
 *
 * The game draws everything in its canvas, so a key typed while the canvas
 * (or nothing in particular: the page itself) has focus is the game's. A key
 * typed while something else on the page has focus, such as a field, button
 * or slider in the debug menu, belongs to that element and must not also
 * move the party or open a menu.
 *
 * @file gameKeyTarget.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
/** Set while a page that only shows the game keeps keys and pad from it. */
export const gameInput = { off: false };

export function isGameKeyTarget(target: EventTarget | null, canvas: Element | null | undefined): boolean {
  if(!target || target === canvas) return true;
  if(typeof Element === 'undefined' || !(target instanceof Element)) return true;
  const doc = target.ownerDocument;
  return target === doc?.body || target === doc?.documentElement;
}
