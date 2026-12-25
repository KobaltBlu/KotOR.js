/**
 * @file useRowNames.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { useEffect, useRef } from "react";

import { rowControlNames } from "@apps/forge/helpers/nameRowControls";

/** Marks names given here, so a changed caption can update them. */
const GIVEN = "data-row-name";

/** Names the controls of a row after its visible caption. Give the ref to the row. */
export function useRowNames(captionSelector: string) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const row = ref.current;
    const caption = row?.querySelector(captionSelector)?.textContent?.trim();
    if (!row || !caption) return;
    const fields = Array.from(row.querySelectorAll<HTMLInputElement>("input:not([type=hidden]), select, textarea"))
      .filter((el) => el.hasAttribute(GIVEN) || !(el.hasAttribute("aria-label") || el.labels?.length));
    const numbers = fields.filter((el) => el.type === "number");
    const vector = numbers.length > 1 ? rowControlNames(caption, numbers.length) : [];
    for (const el of fields) {
      el.setAttribute("aria-label", vector[numbers.indexOf(el)] ?? caption);
      el.setAttribute(GIVEN, "");
    }
  });

  return ref;
}
