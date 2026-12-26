import { locStringPreview } from "@apps/forge/dlg/dlgLocString";
import type { ForgeDLG } from "@apps/forge/dlg/ForgeDLG";
import type { ForgeDLGLink, ForgeDLGNode } from "@apps/forge/dlg/ForgeDLGTypes";

/**
 * Search over a conversation's lines: their text, tags, scripts and sounds,
 * and the conditions and comments of the links that lead to them.
 *
 * @file dlgSearch.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface DLGSearchHit {
  node: ForgeDLGNode;
  /** What was found, where the line's own text doesn't show it: "Condition: k_hjuh_w10". */
  why?: string;
}

type Field = [label: string, value: string];

function nodeFields(node: ForgeDLGNode): Field[] {
  return [
    ["Comment", node.comment],
    ["Speaker", node.speaker],
    ["Listener", node.listener],
    ["Voice", node.voResRef],
    ["Sound", node.sound],
    ["Script", node.script],
    ["Script", node.script2],
    ["Quest", node.quest],
  ];
}

const linkFields = (link: ForgeDLGLink): Field[] => [
  ["Condition", link.active],
  ["Condition", link.active2],
  ["Link comment", link.comment],
];

const found = (fields: Field[], q: string): string | undefined => {
  const field = fields.find(([, value]) => value && value.toLowerCase().includes(q));
  return field && `${field[0]}: ${field[1]}`;
};

/** The lines that match, in file order; all of them for an empty query. */
export function searchDlgNodes(
  dlg: ForgeDLG,
  query: string,
  texts?: ReadonlyMap<string, string>,
): DLGSearchHit[] {
  const q = query.trim().toLowerCase();
  const nodes = dlg.allNodes();
  if (!q) return nodes.map((node) => ({ node }));

  const byCondition = new Map<string, string>();
  for (const link of dlg.startingLinks.concat(...nodes.map((node) => node.links))) {
    const why = byCondition.has(link.targetId) ? undefined : found(linkFields(link), q);
    if (why) byCondition.set(link.targetId, why);
  }

  return nodes.flatMap((node): DLGSearchHit[] => {
    if ((texts?.get(node.id) || locStringPreview(node.text)).toLowerCase().includes(q)) return [{ node }];
    if (dlg.lineName(node.id).toLowerCase() === q) return [{ node }];
    const why = found(nodeFields(node), q) ?? byCondition.get(node.id);
    return why ? [{ node, why }] : [];
  });
}

/** What of the conversation's own settings matches, if anything. */
export function searchDlgSettings(dlg: ForgeDLG, query: string): string | undefined {
  const q = query.trim().toLowerCase();
  return q ? found([
    ["End script", dlg.endConversation],
    ["Abort script", dlg.endConverAbort],
    ["VO_ID", dlg.voId],
    ["Ambient track", dlg.ambientTrack],
    ["Camera model", dlg.cameraModel],
    ...dlg.stuntList.flatMap((stunt): Field[] => [["Stunt actor", stunt.participant], ["Stunt model", stunt.stuntModel]]),
  ], q) : undefined;
}

/** Where stepping to the next (1) or previous (-1) match goes from the selected line, around the ends. */
export function nextHit(ids: string[], selectedId: string | undefined, step: 1 | -1): string | undefined {
  if (!ids.length) return undefined;
  const at = selectedId ? ids.indexOf(selectedId) : -1;
  if (at < 0) return step > 0 ? ids[0] : ids[ids.length - 1];
  return ids[(at + step + ids.length) % ids.length];
}
