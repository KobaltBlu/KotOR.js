import React, { useEffect, useRef, useState } from "react";

/** Small controls shared by the machinima studio's panes. */

export const IconButton: React.FC<{
  title: string; onClick?: () => void; disabled?: boolean; active?: boolean; className?: string; children: React.ReactNode;
}> = ({ title, onClick, disabled, active, className = '', children }) => (
  <button type="button" className={`mib${active ? ' is-active' : ''} ${className}`} title={title} aria-label={title} onClick={onClick} disabled={disabled}>
    {children}
  </button>
);

export const Segmented = <T extends string | number>({ value, options, onChange, size = 'md', label, className = '' }: {
  value: T; options: Array<{ id: T; label: React.ReactNode; hint?: string; disabled?: boolean }>; onChange: (v: T) => void;
  size?: 'sm' | 'md'; label?: string; className?: string;
}) => (
  <div className={`mseg mseg-${size} ${className}`} role="radiogroup" aria-label={label}>
    {options.map((o) => (
      <button key={String(o.id)} type="button" role="radio" aria-checked={o.id === value} title={o.hint} disabled={o.disabled}
        className={o.id === value ? 'is-on' : ''} onClick={() => onChange(o.id)}>
        {o.label}
      </button>
    ))}
  </div>
);

export const Switch: React.FC<{ checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string; hint?: string }> = ({ checked, onChange, disabled, label, hint }) => (
  <label className={`mswitch${disabled ? ' is-disabled' : ''}`}>
    <span className="mswitch-text">{label}{hint && <em>{hint}</em>}</span>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    <span className="mswitch-track"><span className="mswitch-thumb" /></span>
  </label>
);

export const NumberField: React.FC<{
  label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; unit?: string; disabled?: boolean;
}> = ({ label, value, onChange, step = 1, min, max, unit, disabled }) => (
  <label className="mfield">
    <span className="mfield-label">{label}</span>
    <span className="mfield-box">
      <input type="number" value={Number.isFinite(value) ? value : 0} step={step} min={min} max={max} disabled={disabled}
        onChange={(e) => { const n = Number(e.target.value); if (Number.isFinite(n)) onChange(n); }} />
      {unit && <span className="mfield-unit">{unit}</span>}
    </span>
  </label>
);

export const Section: React.FC<{ title: string; aside?: React.ReactNode; children: React.ReactNode }> = ({ title, aside, children }) => (
  <section className="msec">
    <header className="msec-head"><h3>{title}</h3>{aside}</header>
    {children}
  </section>
);

/**
 * A text field that keeps its edit to itself until Enter or leaving the
 * field commits it; Esc puts the old value back. An empty value is never
 * committed.
 */
export const CommitInput: React.FC<{
  value: string; onCommit: (v: string) => void; onCancel?: () => void; autoFocus?: boolean;
  placeholder?: string; className?: string; maxLength?: number; label?: string;
}> = ({ value, onCommit, onCancel, autoFocus, placeholder, className, maxLength = 80, label }) => {
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => { setDraft(value); }, [value]);
  useEffect(() => { if (autoFocus) { ref.current?.focus(); ref.current?.select(); } }, [autoFocus]);
  const commit = () => {
    if (done.current) return;
    const next = draft.trim();
    if (next && next !== value) onCommit(next);
    else { setDraft(value); onCancel?.(); }
  };
  return (
    <input ref={ref} className={className} value={draft} placeholder={placeholder} maxLength={maxLength} aria-label={label}
      spellCheck={false}
      onFocus={() => { done.current = false; }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') { commit(); done.current = true; (e.target as HTMLInputElement).blur(); }
        else if (e.key === 'Escape') { done.current = true; setDraft(value); onCancel?.(); (e.target as HTMLInputElement).blur(); }
      }} />
  );
};
