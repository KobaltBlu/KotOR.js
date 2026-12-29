/**
 * @file useFieldLabel.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { useEffect, useId, useRef } from "react";

/**
 * Ties a visible label to a control that the caller supplies, once it is
 * there, so the label names it and clicking the label goes to it.
 */
export function useFieldLabel<T extends HTMLElement = HTMLDivElement>() {
  const id = useId();
  const labelRef = useRef<HTMLLabelElement>(null);
  const fieldRef = useRef<T>(null);

  useEffect(() => {
    const control = fieldRef.current?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea');
    if (!control || !labelRef.current) return;
    if (!control.id) control.id = `${id}-control`;
    labelRef.current.htmlFor = control.id;
  });

  return { labelRef, fieldRef, labelId: `${id}-label` };
}
