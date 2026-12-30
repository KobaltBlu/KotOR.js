import React, { useState } from "react";

/** The number typed so far, or null while it is still incomplete ("", "-", "."). */
export function parseNumberDraft(text: string): number | null {
  if(!/^\s*[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(text)) return null;
  const value = parseFloat(text);
  return Number.isFinite(value) ? value : null;
}

/**
 * How a value is shown: 7 significant digits (single-precision, as GFF floats
 * are stored), so 15.422656059265137 reads 15.42266. Display only; the value
 * itself changes only when a new number is typed.
 */
export function formatNumberForField(value: number): string {
  if(!Number.isFinite(value)) return '0';
  if(Number.isInteger(value)) return String(value);
  return String(Number(value.toPrecision(7)));
}

export interface ForgeNumberFieldProps {
  /** For a label's htmlFor. */
  id?: string;
  value: number;
  /** Called with each complete number typed; incomplete input is kept but not applied. */
  onCommit: (value: number) => void;
  step?: string;
  className?: string;
  title?: string;
  min?: number;
  max?: number;
  disabled?: boolean;
  'aria-label'?: string;
  /** The id of a datalist of numbers to pick from. */
  list?: string;
  /** The selection holds different values here: show a dash until a number is typed. */
  mixed?: boolean;
}

/**
 * A number input that keeps what is being typed while focused, so a leading
 * minus or a cleared field is not forced to 0 and applied mid-edit. Shows the
 * live value whenever it is not being edited.
 */
export const ForgeNumberField = function(props: ForgeNumberFieldProps){
  const { value, onCommit, step, title, mixed } = props;
  const shown = mixed ? '' : formatNumberForField(value);
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <input
      id={props.id}
      type="number"
      step={step}
      min={props.min}
      max={props.max}
      list={props.list}
      disabled={props.disabled}
      aria-label={props['aria-label']}
      title={title ?? (mixed ? 'Different values: type one to set them all' : undefined)}
      placeholder={mixed ? '—' : undefined}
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
