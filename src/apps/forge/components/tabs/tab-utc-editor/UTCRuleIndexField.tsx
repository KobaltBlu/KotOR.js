/**
 * Numeric 2DA index field: labeled select when options exist, otherwise a GFF-style number input.
 *
 * @file UTCRuleIndexField.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React from "react";

export interface UTCRuleIndexOption {
  id: number;
  label: string;
}

export interface UTCRuleIndexFieldProps {
  /** Names the control for screen readers. */
  label?: string;
  value: number;
  onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void;
  options: UTCRuleIndexOption[];
  emptyTitle: string;
}

export function UTCRuleIndexField(props: UTCRuleIndexFieldProps) {
  if (!props.options.length) {
    return (
      <input
        type="number"
        min={0}
        className="form-select"
        aria-label={props.label}
        value={Number.isFinite(props.value) ? props.value : 0}
        title={props.emptyTitle}
        onChange={props.onChange}
      />
    );
  }
  return (
    <select className="form-select" aria-label={props.label} value={props.value} onChange={props.onChange}>
      {props.options.map((option) => (
        <option key={option.id} value={option.id}>{option.label}</option>
      ))}
    </select>
  );
}
