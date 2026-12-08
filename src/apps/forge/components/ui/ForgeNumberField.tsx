import React, { useState } from "react";

/** The number typed so far, or null while it is still incomplete ("", "-", "."). */
export function parseNumberDraft(text: string): number | null {
  if(!/^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(text)) return null;
  const value = parseFloat(text);
  return Number.isFinite(value) ? value : null;
}

export interface ForgeNumberFieldProps {
  value: number;
  /** Called with each complete number typed; incomplete input is kept but not applied. */
  onCommit: (value: number) => void;
  step?: string;
  className?: string;
  title?: string;
}

/**
 * A number input that keeps what is being typed while focused, so a leading
 * minus or a cleared field is not forced to 0 and applied mid-edit. Shows the
 * live value whenever it is not being edited.
 */
export const ForgeNumberField = function(props: ForgeNumberFieldProps){
  const { value, onCommit, step, title } = props;
  const shown = Number.isFinite(value) ? String(value) : '0';
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      type="number"
      step={step}
      title={title}
      value={draft ?? shown}
      onFocus={() => setDraft(shown)}
      onBlur={() => setDraft(null)}
      onChange={(e) => {
        setDraft(e.target.value);
        const parsed = parseNumberDraft(e.target.value);
        if(parsed !== null) onCommit(parsed);
      }}
      className={props.className ?? "property-editor-input"}
    />
  );
};
