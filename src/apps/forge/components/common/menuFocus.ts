/**
 * Keyboard focus in an open drop-down menu: the arrows, Home and End move it
 * from item to item.
 *
 * @file menuFocus.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** The item `key` moves to from item `at` (-1 for none) of `count`; undefined when it isn't a menu key. */
export function nextMenuIndex(key: string, at: number, count: number): number | undefined {
  if (!count) return undefined;
  switch (key) {
    case "ArrowDown":
    case "ArrowRight":
      return (at + 1) % count;
    case "ArrowUp":
    case "ArrowLeft":
      return (at <= 0 ? count : at) - 1;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return undefined;
  }
}

const itemsOf = (menu: Element): HTMLElement[] =>
  Array.from(menu.querySelectorAll<HTMLElement>('[role^="menuitem"]:not(:disabled)'));

/** Put focus on the menu's first item, unless something in it has it. */
export function focusFirstMenuItem(menu: Element | null | undefined): void {
  if (!menu || menu.contains(document.activeElement)) return;
  itemsOf(menu)[0]?.focus();
}

/** Move focus in the menu for this key; false when it isn't one that moves it. */
export function moveMenuFocus(menu: Element, key: string): boolean {
  const items = itemsOf(menu);
  const next = nextMenuIndex(key, items.indexOf(document.activeElement as HTMLElement), items.length);
  if (next === undefined) return false;
  items[next].focus();
  return true;
}
