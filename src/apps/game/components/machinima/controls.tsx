import React from "react";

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
