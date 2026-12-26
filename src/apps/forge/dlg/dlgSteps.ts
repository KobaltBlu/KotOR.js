import type { ForgeDLG } from "@apps/forge/dlg/ForgeDLG";

/**
 * Moving from line to line along the links.
 *
 * @file dlgSteps.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const leadsTo = (dlg: ForgeDLG, ownerId: string | undefined, id: string): boolean =>
  !!ownerId && dlg.linksOf(ownerId).some((link) => link.targetId === id);

/**
 * The line that leads to this one, or "start". Of several, `via` if it is
 * one of them: the line it was reached from. Undefined when nothing does.
 */
export function parentOf(dlg: ForgeDLG, id: string, via?: string): string | undefined {
  if (leadsTo(dlg, via, id)) return via;
  if (dlg.isStart(id)) return "start";
  return dlg.allNodes().find((node) => leadsTo(dlg, node.id, id))?.id;
}

export type DLGDirection = "in" | "out" | "previous" | "next";

/**
 * Where an arrow key goes from the selected line ("root" for the
 * conversation): to what leads here, to the first line it leads on to, or to
 * the one before or after it under the same line. Undefined at an end.
 */
export function stepLine(dlg: ForgeDLG, selectedId: string, direction: DLGDirection, via?: string): string | undefined {
  if (direction === "out") {
    return dlg.linksOf(selectedId === "root" ? "start" : selectedId).find((link) => dlg.getNode(link.targetId))?.targetId;
  }
  const parent = selectedId === "root" ? undefined : parentOf(dlg, selectedId, via);
  if (direction === "in") return parent === "start" ? "root" : parent;
  if (!parent) return undefined;
  const beside = dlg.linksOf(parent).map((link) => link.targetId).filter((id) => dlg.getNode(id));
  return beside[beside.indexOf(selectedId) + (direction === "next" ? 1 : -1)];
}
