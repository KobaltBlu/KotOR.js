import { dlgConditionLabel } from "@apps/forge/dlg/dlgConditionLabel";
import type { ForgeDLG } from "@apps/forge/dlg/ForgeDLG";
import type { ForgeDLGNode } from "@apps/forge/dlg/ForgeDLGTypes";

/**
 * Going through a dialog the way the game does: the lines heard so far, and
 * what can come after them.
 *
 * @file dlgWalk.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface DLGWalk {
  /** The line it was begun at, when that isn't one of the starts. */
  from?: string;
  /** The lines so far, by id. A line can come more than once. */
  trail: string[];
}

export interface DLGWalkChoice {
  linkId: string;
  node: ForgeDLGNode;
  /** What must hold for the game to offer it, if anything. */
  condition: string;
}

export interface DLGWalkChoices {
  /** The player picks a reply; of entries the game takes the first whose condition holds. */
  kind: "reply" | "entry";
  choices: DLGWalkChoice[];
}

export function walkChoices(dlg: ForgeDLG, walk: DLGWalk): DLGWalkChoices {
  const last = walk.trail.length ? dlg.getNode(walk.trail[walk.trail.length - 1]) : undefined;
  const kind = last?.kind === "entry" ? "reply" : "entry";
  const choices: DLGWalkChoice[] = [];
  for (const link of last ? last.links : dlg.startingLinks) {
    const node = dlg.getNode(link.targetId);
    if (!node) continue;
    const condition = dlgConditionLabel(link);
    choices.push({ linkId: link.id, node, condition });
    // The game never gets to the entries after one that always holds.
    if (kind === "entry" && !condition) break;
  }
  return { kind, choices };
}

/** The entry the game goes on to without anything to choose. */
function onlyNext(dlg: ForgeDLG, walk: DLGWalk): string | undefined {
  const { kind, choices } = walkChoices(dlg, walk);
  return kind === "entry" && choices.length === 1 && !choices[0].condition ? choices[0].node.id : undefined;
}

function settle(dlg: ForgeDLG, walk: DLGWalk): DLGWalk {
  const next = onlyNext(dlg, walk);
  return next ? { ...walk, trail: walk.trail.concat(next) } : walk;
}

export function startWalk(dlg: ForgeDLG, from?: string): DLGWalk {
  return settle(dlg, { from, trail: from ? [from] : [] });
}

export function walkOn(dlg: ForgeDLG, walk: DLGWalk, targetId: string): DLGWalk {
  return settle(dlg, { ...walk, trail: walk.trail.concat(targetId) });
}

/** To the choice before the last one made. Undefined at the first. */
export function walkBack(dlg: ForgeDLG, walk: DLGWalk): DLGWalk | undefined {
  const least = walk.from ? 1 : 0;
  for (let length = walk.trail.length - 1; length >= least; length--) {
    const before = { ...walk, trail: walk.trail.slice(0, length) };
    if (!onlyNext(dlg, before)) return before;
  }
  return undefined;
}

/** The walk as far as its lines are still there, after the dialog was edited. */
export function keepWalk(dlg: ForgeDLG, walk: DLGWalk): DLGWalk {
  const gone = walk.trail.findIndex((id) => !dlg.getNode(id));
  if (gone < 0) return walk;
  return gone === 0 ? startWalk(dlg) : { ...walk, trail: walk.trail.slice(0, gone) };
}
