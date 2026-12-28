/**
 * What a key does in an open menu bar. Items are named by their place in each
 * menu on the way to them: "0-3-1" is the second item of the submenu that the
 * first menu's fourth item opens.
 *
 * @file menuKeys.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type { ForgeMenuItem } from "@apps/forge/components/common/forgeMenuItem";

export function isSelectable(item: ForgeMenuItem | undefined): boolean {
  return !!item && !item.separator && !item.header && !item.disabled;
}

const parentOf = (path: string): string => path.slice(0, path.lastIndexOf("-"));

/** The submenu an item is in, or null when it is in the menu itself. */
export function submenuPathOf(path: string): string | null {
  const parent = parentOf(path);
  return parent.includes("-") ? parent : null;
}

function itemsUnder(items: ForgeMenuItem[], path: string): ForgeMenuItem[] {
  return path.split("-").reduce<ForgeMenuItem[]>((list, index) => list[Number(index)]?.children ?? [], items);
}

export type MenuKeyStep =
  | { kind: "close" }
  /** Open the menu this many places along the bar. */
  | { kind: "top"; offset: number }
  /** Point at an item, opening the submenu it is in. */
  | { kind: "point"; path: string }
  | { kind: "run"; item: ForgeMenuItem };

/** What `key` does with menu `openMenu` open and `activePath` pointed at; undefined when it isn't a menu key. */
export function menuKeyStep(items: ForgeMenuItem[], openMenu: number, activePath: string | null, key: string): MenuKeyStep | undefined {
  const inMenu = !!activePath?.startsWith(`${openMenu}-`);
  const path = inMenu ? activePath! : String(openMenu);
  const menuPath = inMenu ? parentOf(path) : path;
  const siblings = itemsUnder(items, menuPath);
  const at = inMenu ? Number(path.slice(menuPath.length + 1)) : -1;
  const active = siblings[at];
  const nested = menuPath.includes("-");
  const intoSubmenu = (): MenuKeyStep | undefined => {
    if (!isSelectable(active) || !active.children?.length) return undefined;
    const first = active.children.findIndex(isSelectable);
    return first < 0 ? undefined : { kind: "point", path: `${path}-${first}` };
  };
  switch (key) {
    case "Escape":
      return nested ? { kind: "point", path: menuPath } : { kind: "close" };
    case "ArrowLeft":
      return nested ? { kind: "point", path: menuPath } : { kind: "top", offset: -1 };
    case "ArrowRight":
      return intoSubmenu() ?? { kind: "top", offset: 1 };
    case "ArrowDown":
    case "ArrowUp": {
      const selectable = siblings.map((item, index) => (isSelectable(item) ? index : -1)).filter((index) => index >= 0);
      if (!selectable.length) return undefined;
      const from = selectable.indexOf(at);
      const next = key === "ArrowDown"
        ? (from + 1) % selectable.length
        : (from <= 0 ? selectable.length : from) - 1;
      return { kind: "point", path: `${menuPath}-${selectable[next]}` };
    }
    case "Enter":
    case " ":
      if (!isSelectable(active)) return undefined;
      return active.children?.length ? intoSubmenu() : { kind: "run", item: active };
    default:
      return undefined;
  }
}
