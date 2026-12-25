/**
 * Puts the menus of the open editor into Forge's main menu, so there is one
 * menu bar.
 *
 * @file editorMenus.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type { ForgeMenuItem } from "@apps/forge/components/common/forgeMenuItem";

/** The main menu has these already, and they act on the open editor. */
const IN_MAIN_MENU = /^(Save|Save As|Undo|Redo)(\.\.\.|…)?$/;

/** Where an editor's items go in a menu that both have: before this item, or at the top. */
const PLACE_BEFORE: Record<string, string> = {
  File: "forge.file.closeEditor",
  Edit: "forge.edit.searchInFiles",
};

/** What an editor adds of its own, without the lines left over around what was taken out. */
export function ownMenuItems(children: ForgeMenuItem[] = []): ForgeMenuItem[] {
  const kept = children.filter((item) => !IN_MAIN_MENU.test(item.label ?? ""));
  return kept.filter((item, i) => !item.separator || (i > 0 && i < kept.length - 1 && !kept[i - 1].separator));
}

export function mergeEditorMenus(main: ForgeMenuItem[], editor: ForgeMenuItem[] = []): ForgeMenuItem[] {
  const merged = [...main];
  for (const menu of editor) {
    const own = ownMenuItems(menu.children);
    if (!own.length) continue;
    const at = merged.findIndex((item) => item.label === menu.label);
    if (at < 0) {
      const help = merged.findIndex((item) => item.label === "Help");
      merged.splice(help < 0 ? merged.length : help, 0, { ...menu, children: own });
      continue;
    }
    const children = merged[at].children ?? [];
    const place = Math.max(0, children.findIndex((item) => item.id === PLACE_BEFORE[menu.label ?? ""]));
    merged[at] = { ...merged[at], children: [...children.slice(0, place), ...own, { separator: true }, ...children.slice(place)] };
  }
  return merged;
}
