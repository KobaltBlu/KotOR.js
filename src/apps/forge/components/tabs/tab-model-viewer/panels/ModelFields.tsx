/**
 * Small property rows for the model editor's panels: each shows a value and,
 * when the panel is editable, edits it in place.
 *
 * @file ModelFields.tsx
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React, { useEffect, useState } from "react";
import { PropertyRow } from "@apps/forge/components/PropertyRow";
import { ForgeNumberField } from "@apps/forge/components/ui";
import { openResRefBrowser } from "@apps/forge/helpers/openGameResRefPicker";
import type { ResRefKind } from "@apps/forge/states/modal/ModalResRefBrowserState";

export const PropRow: React.FC<{ label: string; title?: string; children: React.ReactNode }> = ({ label, title, children }) => (
  <PropertyRow title={title}>
    <span className="property-editor-label">{label}</span>
    <span className="property-editor-value">{children}</span>
  </PropertyRow>
);

const fmt = (v: number, digits = 4) => (Number.isFinite(v) ? String(Number(v.toFixed(digits))) : "—");

export interface NumberPropProps {
  label: string;
  value: number;
  editable: boolean;
  onCommit: (value: number) => void;
  step?: string;
  title?: string;
  /** Whole numbers only. */
  integer?: boolean;
}

export const NumberProp: React.FC<NumberPropProps> = ({ label, value, editable, onCommit, step, title, integer }) => (
  <PropRow label={label} title={title}>
    {editable ? (
      <ForgeNumberField
        value={value ?? 0}
        step={step ?? (integer ? "1" : "0.01")}
        onCommit={(v) => onCommit(integer ? Math.round(v) : v)}
      />
    ) : fmt(value ?? 0)}
  </PropRow>
);

export const CheckProp: React.FC<{ label: string; value: boolean; editable: boolean; onChange: (value: boolean) => void; title?: string }> = ({ label, value, editable, onChange, title }) => (
  <PropRow label={label} title={title}>
    {editable ? (
      <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked)} />
    ) : (value ? "Yes" : "No")}
  </PropRow>
);

export interface TextPropProps {
  label: string;
  value: string;
  editable: boolean;
  /** Apply the text; return why it was refused, if it was. */
  onCommit: (value: string) => string | undefined | void;
  maxLength?: number;
  title?: string;
  /** Offer a game resource browser of this kind beside the field. */
  browse?: ResRefKind;
  /** Suggestions shown while typing. */
  options?: string[];
}

/** Text that applies on Enter or leaving the field, and shows why it was refused. */
export const TextProp: React.FC<TextPropProps> = ({ label, value, editable, onCommit, maxLength, title, browse, options }) => {
  const [draft, setDraft] = useState(value ?? "");
  const [error, setError] = useState("");
  const listId = options ? `mvp-list-${label.replace(/\W/g, "")}` : undefined;
  useEffect(() => { setDraft(value ?? ""); setError(""); }, [value]);
  const commit = (text: string) => {
    if (text === (value ?? "")) { setError(""); return; }
    const refused = onCommit(text);
    if (refused) { setError(refused); setDraft(value ?? ""); } else setError("");
  };
  if (!editable) return <PropRow label={label} title={title}>{value || "—"}</PropRow>;
  return (
    <PropRow label={label} title={error || title}>
      <span className="mvp-text-prop">
        <input
          type="text"
          className={`input${error ? " is-invalid" : ""}`}
          value={draft}
          maxLength={maxLength}
          list={listId}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => commit(draft.trim())}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit(draft.trim());
            if (e.key === "Escape") { setDraft(value ?? ""); setError(""); }
          }}
        />
        {browse ? (
          <button className="forge-btn forge-btn--sm" title="Browse" onClick={() => openResRefBrowser(browse, (picked) => commit(picked.toLowerCase()), value)}>
            …
          </button>
        ) : null}
        {listId ? <datalist id={listId}>{options!.map((o) => <option key={o} value={o} />)}</datalist> : null}
      </span>
      {error ? <span className="mvp-prop-error">{error}</span> : null}
    </PropRow>
  );
};

export const SelectProp: React.FC<{ label: string; value: number; editable: boolean; options: [number, string][]; onChange: (value: number) => void }> = ({ label, value, editable, options, onChange }) => (
  <PropRow label={label}>
    {editable ? (
      <select className="input" value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.some(([v]) => v === value) ? null : <option value={value}>{value}</option>}
        {options.map(([v, name]) => <option key={v} value={v}>{name}</option>)}
      </select>
    ) : (options.find(([v]) => v === value)?.[1] ?? String(value))}
  </PropRow>
);

const to255 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
export const colorHex = (c: { r: number; g: number; b: number }) =>
  `#${[c.r, c.g, c.b].map((v) => to255(v).toString(16).padStart(2, "0")).join("")}`;

/** Three numbers (a colour, a vector); a colour also gets a swatch picker. */
export const TripleProp: React.FC<{ label: string; value: [number, number, number]; editable: boolean; color?: boolean; onCommit: (value: [number, number, number]) => void }> = ({ label, value, editable, color, onCommit }) => {
  const swatch = color ? { r: value[0], g: value[1], b: value[2] } : undefined;
  if (!editable) {
    return (
      <PropRow label={label}>
        {swatch ? <span className="mvp-color-swatch" style={{ backgroundColor: colorHex(swatch) }} /> : null}
        {value.map((v) => fmt(v, 3)).join(", ")}
      </PropRow>
    );
  }
  return (
    <PropRow label={label}>
      <span className="mvp-triple-prop">
        {swatch ? (
          <input
            type="color"
            value={colorHex(swatch)}
            onChange={(e) => {
              const hex = e.target.value;
              onCommit([1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]);
            }}
          />
        ) : null}
        {value.map((v, i) => (
          <ForgeNumberField
            key={i}
            value={v}
            step="0.01"
            onCommit={(n) => { const next = [...value] as [number, number, number]; next[i] = n; onCommit(next); }}
          />
        ))}
      </span>
    </PropRow>
  );
};
