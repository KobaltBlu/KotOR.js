/**
 * The tags a dialog already has for who speaks, listens and moves.
 *
 * @file dlgNames.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type { ForgeDLG } from "@apps/forge/dlg/ForgeDLG";

/** The game takes these for the one spoken to and the player. */
const OWNER_AND_PLAYER = ["OWNER", "PLAYER"];

/** The most used first, without `current`: a field needs no suggestion of what it holds. */
export function dialogNames(dlg: ForgeDLG, current = ""): string[] {
  const names = new Map<string, { name: string; uses: number }>();
  const add = (raw: string | undefined, uses = 1) => {
    const name = (raw || "").trim();
    const key = name.toLowerCase();
    if (!key || key === current.trim().toLowerCase()) return;
    const known = names.get(key);
    if (known) known.uses += uses;
    else names.set(key, { name, uses });
  };
  for (const node of dlg.allNodes()) {
    add(node.speaker);
    add(node.listener);
    for (const animation of node.animations) add(animation.participant);
  }
  for (const stunt of dlg.stuntList) add(stunt.participant);
  for (const name of OWNER_AND_PLAYER) add(name, 0);
  return [...names.values()].sort((a, b) => b.uses - a.uses || a.name.localeCompare(b.name)).map(({ name }) => name);
}
