import type { ForgeDLGDocument, ForgeDLGLink, ForgeDLGNode } from "@apps/forge/dlg/ForgeDLGTypes";

/**
 * What an undo or redo changed, so the editor can show it.
 *
 * @file dlgChange.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** `isChild` follows from the links of other lines, so it is no change to this one. */
const linkKey = (link: ForgeDLGLink): object => ({ ...link, isChild: 0, source: undefined as unknown });
const nodeKey = (node: ForgeDLGNode) => JSON.stringify({ ...node, source: undefined, links: node.links.map(linkKey) });
const settingsKey = (dlg: ForgeDLGDocument) => JSON.stringify([
  dlg.conversationType, dlg.computerType, dlg.voId, dlg.cameraModel, dlg.endConversation, dlg.endConverAbort,
  dlg.ambientTrack, dlg.animatedCut, dlg.skippable, dlg.delayEntry, dlg.delayReply, dlg.unequipItems,
  dlg.unequipHeadItem, dlg.alienRaceOwner, dlg.recordNoVO, dlg.oldHitCheck, dlg.postProcOwner, dlg.stuntList,
  dlg.startingLinks.map(linkKey),
]);

const linesOf = (dlg: ForgeDLGDocument) => new Map(dlg.entries.concat(dlg.replies).map((node) => [node.id, node]));

/**
 * The line to show after the conversation went from `before` to `after`, or
 * "root" for its settings and starts. Of several, the one that was selected
 * when the edit was made. Undefined when no line there is changed.
 */
export function changedLine(before: ForgeDLGDocument, after: ForgeDLGDocument, selectedThen?: string): string | undefined {
  const was = linesOf(before);
  const back: string[] = [];
  const edited: string[] = [];
  for (const [id, node] of linesOf(after)) {
    const old = was.get(id);
    if (!old) back.push(id);
    else if (nodeKey(old) !== nodeKey(node)) edited.push(id);
  }
  if (selectedThen && (back.includes(selectedThen) || edited.includes(selectedThen))) return selectedThen;
  return back[0] ?? edited[0] ?? (settingsKey(before) !== settingsKey(after) ? "root" : undefined);
}
