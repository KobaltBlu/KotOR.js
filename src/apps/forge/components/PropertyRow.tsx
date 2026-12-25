/**
 * @file PropertyRow.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { useEffect, useRef } from "react";

import { rowControlNames } from "@apps/forge/helpers/nameRowControls";

/** Names this component gave out, so a changed caption can update them. */
const GIVEN = "data-row-name";

/** A sidebar property row. Its caption also names the controls beside it. */
export const PropertyRow = (props: React.HTMLAttributes<HTMLDivElement>) => {
  const { className, ...rest } = props;
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const row = ref.current;
    const caption = row?.querySelector(".property-editor-label")?.textContent ?? "";
    if (!row || !caption.trim()) return;
    const fields = Array.from(row.querySelectorAll<HTMLInputElement>("input:not([type=hidden]), select, textarea"))
      .filter((el) => el.hasAttribute(GIVEN) || !(el.hasAttribute("aria-label") || el.labels?.length));
    const numbers = fields.filter((el) => el.type === "number");
    const vector = numbers.length > 1 ? rowControlNames(caption, numbers.length) : [];
    for (const el of fields) {
      const at = numbers.indexOf(el);
      el.setAttribute("aria-label", vector[at] ?? caption.trim());
      el.setAttribute(GIVEN, "");
    }
  });

  return <div {...rest} ref={ref} className={`property-editor-row${className ? ` ${className}` : ""}`} />;
};
