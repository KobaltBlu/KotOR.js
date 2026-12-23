import React, { useMemo } from "react";
import * as KotOR from "@apps/game/KotOR";
import type { FilterControl, FilterPresetId, PictureFilter, Vec3Tuple } from "@apps/game/KotOR";
import { Slider } from "./controls";
import { IconUndo } from "./icons";

/**
 * The form for a picture filter: a look, one of the game's own screen
 * effects and a strength, with every slider under Advanced. Used for the
 * sequence's filter and for a filter clip's.
 */

// The wash can be brighter than white (up to 1.5) so tinted pictures do not go dark; the swatch shows it scaled down.
const toHex = (c: Vec3Tuple) => {
  const top = Math.max(1, ...c);
  return '#' + c.map((v) => Math.round((Math.max(0, v) / top) * 255).toString(16).padStart(2, '0')).join('');
};
const fromHex = (hex: string): Vec3Tuple => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round((v / 255) * 1000) / 1000) as Vec3Tuple;
};

export const FilterEditor: React.FC<{
  filter: PictureFilter | undefined;
  /** The new filter (undefined for none at all) and the part of it that changed, to group undo by. */
  onChange: (filter: PictureFilter | undefined, field: string) => void;
}> = ({ filter, onChange }) => {
  const effects = useMemo(() => KotOR.Machinima.gameEffects(), []);
  const f = filter ?? {};
  const settings = KotOR.filterSettings(filter);
  const effect = f.effect ? KotOR.findGameEffect(effects, f.effect) : undefined;
  const on = !!(f.preset || f.effect || Object.keys(f.adjust ?? {}).length);

  const change = (patch: Partial<PictureFilter>, field: string) => {
    const next: PictureFilter = { ...f, ...patch };
    for (const key of Object.keys(next) as Array<keyof PictureFilter>) if (next[key] === undefined) delete next[key];
    if (next.adjust && !Object.keys(next.adjust).length) delete next.adjust;
    onChange(next.preset || next.effect || next.adjust ? next : undefined, field);
  };
  const adjust = (name: FilterControl | 'color', value: number | Vec3Tuple) => change({ adjust: { ...f.adjust, [name]: value } }, name);

  return (
    <>
      <label className="mfield mfield-wide">
        <span className="mfield-label">Look</span>
        <span className="mfield-box">
          {/* A new look starts from its own settings. */}
          <select value={f.preset ?? ''} onChange={(e) => change({ preset: (e.target.value || undefined) as FilterPresetId | undefined, adjust: undefined }, 'preset')}>
            <option value="">None</option>
            {KotOR.FILTER_PRESET_IDS.map((id) => <option key={id} value={id}>{KotOR.FILTER_PRESETS[id].label}</option>)}
          </select>
        </span>
      </label>
      <label className="mfield mfield-wide">
        <span className="mfield-label">Game effect</span>
        <span className="mfield-box">
          <select value={effect?.id ?? f.effect ?? ''} onChange={(e) => change({ effect: e.target.value || undefined }, 'effect')}>
            <option value="">None</option>
            {f.effect && !effect && <option value={f.effect}>{KotOR.effectName(f.effect)} (not in this game)</option>}
            {effects.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}
          </select>
        </span>
      </label>
      {on && (
        <Slider label="Strength" value={f.amount ?? 1} min={0} max={1} step={0.01} text={`${Math.round((f.amount ?? 1) * 100)}%`}
          onChange={(v) => change({ amount: v === 1 ? undefined : v }, 'amount')} />
      )}
      {effect && !effect.blends && <p className="mnote">{effect.label} is either on or off: it switches on at 50%.</p>}
      <details className="mfilter-more">
        <summary>Advanced</summary>
        {KotOR.FILTER_CONTROL_NAMES.map((name) => {
          const control = KotOR.FILTER_CONTROLS[name];
          const value = settings[name] ?? 0;
          return (
            <React.Fragment key={name}>
              <Slider label={control.label} hint={control.hint} value={value} min={control.min} max={control.max} step={0.01}
                text={name === 'exposure' ? `${value > 0 ? '+' : ''}${value.toFixed(2)}` : `${value > 0 && control.min < 0 ? '+' : ''}${Math.round(value * 100)}`}
                onChange={(v) => adjust(name, v)} />
              {name === 'colorize' && value > 0 && (
                <label className="mfield mfield-wide">
                  <span className="mfield-label">Wash colour</span>
                  <span className="mfield-box"><input type="color" value={toHex(settings.color ?? [1, 1, 1])} onChange={(e) => adjust('color', fromHex(e.target.value))} /></span>
                </label>
              )}
            </React.Fragment>
          );
        })}
        {f.adjust && (
          <div className="mrow">
            <button type="button" className="mbtn mbtn-ghost mbtn-sm" onClick={() => change({ adjust: undefined }, 'reset')}><IconUndo size={12} /> Reset sliders</button>
          </div>
        )}
      </details>
    </>
  );
};
