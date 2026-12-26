import type { ForgeDLGLink } from "@apps/forge/dlg/ForgeDLGTypes";

/** What must hold for a link to be offered, as its card shows it: "not c_has_item AND c_is_male". */
export function dlgConditionLabel(link: Pick<ForgeDLGLink, "active" | "active2" | "logic" | "params" | "params2">): string {
  const parts: string[] = [];
  if (link.active) parts.push(link.params?.not ? `not ${link.active}` : link.active);
  if (link.active2) parts.push(link.params2?.not ? `not ${link.active2}` : link.active2);
  return parts.join(link.logic ? " OR " : " AND ");
}
