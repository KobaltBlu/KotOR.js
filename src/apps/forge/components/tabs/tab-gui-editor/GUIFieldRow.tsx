/**
 * @file GUIFieldRow.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React from "react";
import { InfoBubble } from "@apps/forge/components/info-bubble/InfoBubble";
import { useFieldLabel } from "@apps/forge/helpers/useFieldLabel";

/** A label and its control in the GUI inspector. */
export function FieldRow(props: { label: string; info?: string; children: React.ReactNode }) {
  const { labelRef, fieldRef, labelId } = useFieldLabel();
  const text = (
    <label ref={labelRef} id={labelId} className={`tab-gui-editor__field-label${props.info ? " tab-gui-editor__field-label--help" : ""}`}>
      {props.label}
    </label>
  );
  return (
    <div className="tab-gui-editor__field">
      {props.info ? <InfoBubble content={props.info} position="right" maxWidth={320}>{text}</InfoBubble> : text}
      <div ref={fieldRef} className="tab-gui-editor__field-ctrl">{props.children}</div>
    </div>
  );
}
