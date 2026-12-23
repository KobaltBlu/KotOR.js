import React, { useEffect, useRef, useState } from "react";
import type { Vec3Tuple } from "@apps/game/KotOR";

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

/**
 * A number that takes effect on Enter or on leaving the field, not at each
 * digit, for values other things move along with. The arrows take effect at once.
 */
export const CommitNumber: React.FC<{
  label: string; value: number; onCommit: (v: number) => void; step?: number; min?: number; max?: number; unit?: string; disabled?: boolean;
}> = ({ label, value, onCommit, step = 1, min, max, unit, disabled }) => {
  const shown = String(Math.round(value * 1000) / 1000);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = (text: string | null) => {
    setDraft(null);
    const n = Number(text);
    if (text === null || !text.trim() || !Number.isFinite(n) || text === shown) return;
    onCommit(Math.max(min ?? -Infinity, Math.min(max ?? Infinity, n)));
  };
  return (
    <label className="mfield">
      <span className="mfield-label">{label}</span>
      <span className="mfield-box">
        <input type="number" value={draft ?? shown} step={step} min={min} max={max} disabled={disabled}
          // Typing has an input type; the field's own arrows do not.
          onChange={(e) => { if ((e.nativeEvent as InputEvent).inputType) setDraft(e.target.value); else commit(e.target.value); }}
          onBlur={() => commit(draft)}
          onKeyDown={(e) => { if (e.key === 'Enter') commit(draft); else if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); } }} />
        {unit && <span className="mfield-unit">{unit}</span>}
      </span>
    </label>
  );
};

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
  placeholder?: string; className?: string; maxLength?: number; label?: string; list?: string; disabled?: boolean;
}> = ({ value, onCommit, onCancel, autoFocus, placeholder, className, maxLength = 80, label, list, disabled }) => {
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => { setDraft(value); }, [value]);
  useEffect(() => { if (autoFocus) { ref.current?.focus(); ref.current?.select(); } }, [autoFocus]);
  const commit = () => {
    if (done.current) return;
    const next = draft.trim();
    // Show the value kept: an accepted edit comes back as a new `value`, a refused one does not.
    setDraft(value);
    if (next && next !== value) onCommit(next);
    else onCancel?.();
  };
  return (
    <input ref={ref} className={className} value={draft} placeholder={placeholder} maxLength={maxLength} aria-label={label} list={list} disabled={disabled}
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

export const Slider: React.FC<{
  label: string; hint?: string; value: number; min: number; max: number; step: number; text: string; onChange: (v: number) => void;
}> = ({ label, hint, value, min, max, step, text, onChange }) => (
  <label className="mslider" title={hint}>
    <span className="mfield-label">{label}</span>
    <span className="mval">{text}</span>
    <input className="mrange" type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
  </label>
);

const toHex = (c: Vec3Tuple) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const fromHex = (hex: string): Vec3Tuple => {
  const n = parseInt(hex.slice(1), 16);
  const r3 = (v: number) => Math.round((v / 255) * 1000) / 1000;
  return [r3((n >> 16) & 255), r3((n >> 8) & 255), r3(n & 255)];
};

/** A colour as red, green and blue from 0 to 1. */
export const ColorField: React.FC<{ label: string; value: Vec3Tuple; onChange: (v: Vec3Tuple) => void }> = ({ label, value, onChange }) => (
  <label className="mfield">
    <span className="mfield-label">{label}</span>
    <span className="mfield-box"><input type="color" value={toHex(value)} onChange={(e) => onChange(fromHex(e.target.value))} /></span>
  </label>
);

/** `list` is the id of a datalist to suggest from. */
export const TextField: React.FC<{
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; list?: string; maxLength?: number; mono?: boolean;
}> = ({ label, value, onChange, placeholder, list, maxLength, mono }) => (
  <label className="mfield mfield-wide">
    <span className="mfield-label">{label}</span>
    <span className="mfield-box">
      <input className={mono ? 'mmono' : undefined} value={value} placeholder={placeholder} maxLength={maxLength}
        list={list} spellCheck={false} onChange={(e) => onChange(e.target.value)} />
    </span>
  </label>
);
