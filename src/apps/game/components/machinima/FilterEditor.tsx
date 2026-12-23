import React, { useEffect, useMemo, useState } from "react";
import * as KotOR from "@apps/game/KotOR";
import type { FilterControl, FilterPresetId, PictureFilter, SavedLook, Vec3Tuple } from "@apps/game/KotOR";
import { CommitInput, IconButton, Segmented, Slider } from "./controls";
import { IconRename, IconSave, IconTrash, IconUndo, IconUpload } from "./icons";

/**
 * The form for a picture filter: a look, one of the game's own screen
 * effects, a colour file and a strength, with every slider under Advanced.
 * Used for the sequence's filter and for a filter clip's.
 */

/** How the filter is compared with the picture before it. */
export type FilterCompare = 'after' | 'before' | 'split';

// The wash can be brighter than white (up to 1.5) so tinted pictures do not go dark; the swatch shows it scaled down.
const toHex = (c: Vec3Tuple) => {
  const top = Math.max(1, ...c);
  return '#' + c.map((v) => Math.round((Math.max(0, v) / top) * 255).toString(16).padStart(2, '0')).join('');
};
const fromHex = (hex: string): Vec3Tuple => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round((v / 255) * 1000) / 1000) as Vec3Tuple;
};

/** What is kept in the browser, looked up again after a change. */
function useStored<T>(read: () => Promise<T[]>): [T[], () => void] {
  const [list, setList] = useState<T[]>([]);
  const [round, setRound] = useState(0);
  useEffect(() => {
    let current = true;
    read().then((found) => { if (current) setList(found); }, () => { /* no storage: there is nothing kept */ });
    return () => { current = false; };
  }, [round]);
  return [list, () => setRound((n) => n + 1)];
}

const LOOK = 'look:';

/** The look and the ones saved: pick one, or save the filter as it is now. */
const LookFields: React.FC<{
  filter: PictureFilter | undefined; on: boolean; onPick: (filter: PictureFilter | undefined, field: string) => void; onError: (error: unknown) => void;
}> = ({ filter, on, onPick, onError }) => {
  const [looks, reload] = useStored(KotOR.savedLooks);
  const [naming, setNaming] = useState<'save' | 'rename' | null>(null);
  // The saved look used last, whose name is offered again once it has been changed.
  const [last, setLast] = useState<string | null>(null);
  const saved = on ? looks.find((look) => KotOR.sameFilter(look.filter, filter)) : undefined;
  const value = saved ? LOOK + saved.name : filter?.preset ?? (on ? 'custom' : '');

  const pick = (id: string) => {
    if (id.startsWith(LOOK)) {
      const look = looks.find(({ name }) => name === id.slice(LOOK.length));
      if (!look) return;
      setLast(look.name);
      onPick(JSON.parse(JSON.stringify(look.filter)), 'look');
      return;
    }
    // A new look starts from its own settings; what a saved one brought with it goes.
    const next: PictureFilter = saved ? {} : { ...filter };
    delete next.adjust;
    delete next.preset;
    if (id) next.preset = id as FilterPresetId;
    onPick(next, 'preset');
  };
  const done = (work: Promise<void>) => { setNaming(null); work.then(reload, onError); };
  const commit = (name: string) => {
    const taken = looks.some((look: SavedLook) => look.name === name);
    if (taken && !window.confirm(`A saved look is already called "${name}". Replace it?`)) { setNaming(null); return; }
    setLast(name);
    done(naming === 'rename' && saved ? KotOR.renameLook(saved.name, name) : KotOR.saveLook(name, filter!));
  };

  return (
    <>
      <label className="mfield mfield-wide">
        <span className="mfield-label">Look</span>
        <span className="mfield-box">
          <select value={value} onChange={(e) => pick(e.target.value)}>
            <option value="">None</option>
            {value === 'custom' && <option value="custom" disabled>Your own settings</option>}
            <optgroup label="Ready-made">
              {KotOR.FILTER_PRESET_IDS.map((id) => <option key={id} value={id}>{KotOR.FILTER_PRESETS[id].label}</option>)}
            </optgroup>
            {looks.length > 0 && (
              <optgroup label="Saved">
                {looks.map(({ name }) => <option key={name} value={LOOK + name}>{name}</option>)}
              </optgroup>
            )}
          </select>
        </span>
      </label>
      {naming ? (
        <label className="mfield mfield-wide">
          <span className="mfield-label">Name of the look</span>
          <span className="mfield-box">
            <CommitInput value={naming === 'rename' ? saved?.name ?? '' : ''} placeholder={last ?? 'e.g. Korriban dusk'} autoFocus maxLength={40} label="Name of the look"
              onCommit={commit} onCancel={() => setNaming(null)} />
          </span>
        </label>
      ) : on && (
        <div className="mrow mlook-row">
          {saved ? (
            <>
              <span className="mnote mgrow">Saved for any sequence</span>
              <IconButton title="Rename this look" onClick={() => setNaming('rename')}><IconRename size={13} /></IconButton>
              <IconButton title="Delete this look (sequences that use it keep theirs)" onClick={() => {
                if (window.confirm(`Delete the saved look "${saved.name}"? Sequences that use it keep their filter.`)) done(KotOR.deleteLook(saved.name));
              }}><IconTrash size={13} /></IconButton>
            </>
          ) : (
            <button type="button" className="mbtn mbtn-ghost mbtn-sm mgrow" title="Keep this filter to use in other sequences" onClick={() => setNaming('save')}><IconSave size={12} /> Save look</button>
          )}
        </div>
      )}
    </>
  );
};

/** The colour file a filter uses. */
const LutFields: React.FC<{ filter: PictureFilter; change: (patch: Partial<PictureFilter>, field: string) => void; onError: (error: unknown) => void }> = ({ filter, change, onError }) => {
  const [names, reload] = useStored(KotOR.lutNames);
  const [missing, setMissing] = useState(false);
  const { lut } = filter;
  useEffect(() => {
    let current = true;
    setMissing(false);
    if (lut) KotOR.loadLut(lut).then((found) => { if (current) setMissing(!found); });
    return () => { current = false; };
  }, [lut, names]);
  const add = (file: File | undefined) => {
    if (file) KotOR.addLut(file).then((name) => { change({ lut: name }, 'lut'); reload(); }, onError);
  };
  return (
    <>
      <div className="mrow">
        <label className="mfield mfield-wide mgrow">
          <span className="mfield-label">Colour file</span>
          <span className="mfield-box">
            <select value={lut ?? ''} onChange={(e) => change({ lut: e.target.value || undefined, ...(e.target.value ? {} : { lutAmount: undefined }) }, 'lut')}>
              <option value="">None</option>
              {[...new Set([...names, ...(lut ? [lut] : [])])].map((name) => <option key={name} value={name}>{KotOR.lutLabel(name)}</option>)}
            </select>
          </span>
        </label>
        <label className="mbtn mbtn-ghost mbtn-sm" title="A .cube file (LUT) from another video editor. One made for a camera's flat log footage will look too strong here">
          <IconUpload size={12} /> Add
          <input type="file" accept=".cube" hidden onChange={(e) => { add(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      </div>
      {missing && <div className="mclip-problems" role="alert">This browser has no colour file called {lut}. Pick another, or add the file again.</div>}
      {lut && (
        <Slider label="Colour file strength" value={filter.lutAmount ?? 1} min={0} max={1} step={0.01} text={`${Math.round((filter.lutAmount ?? 1) * 100)}%`}
          onChange={(v) => change({ lutAmount: v === 1 ? undefined : v }, 'lutAmount')} />
      )}
    </>
  );
};

/** Before, after, or both side by side. */
const COMPARES: Array<{ id: FilterCompare; label: string; hint: string }> = [
  { id: 'after', label: 'After', hint: 'With the filter' },
  { id: 'before', label: 'Before', hint: 'Without the filter (B)' },
  { id: 'split', label: 'Split', hint: 'Both, with a line to drag across the picture' },
];

export const FilterEditor: React.FC<{
  filter: PictureFilter | undefined;
  /** The new filter (undefined for none at all) and the part of it that changed, to group undo by. */
  onChange: (filter: PictureFilter | undefined, field: string) => void;
  compare: FilterCompare;
  onCompare: (compare: FilterCompare) => void;
  onError: (error: unknown) => void;
}> = ({ filter, onChange, compare, onCompare, onError }) => {
  const effects = useMemo(() => KotOR.Machinima.gameEffects(), []);
  const f = filter ?? {};
  const settings = KotOR.filterSettings(filter);
  const effect = f.effect ? KotOR.findGameEffect(effects, f.effect) : undefined;
  const on = !!(f.preset || f.effect || f.lut || Object.keys(f.adjust ?? {}).length);

  const change = (patch: Partial<PictureFilter>, field: string) => {
    apply({ ...f, ...patch }, field);
  };
  const apply = (next: PictureFilter | undefined, field: string) => {
    if (!next) { onChange(undefined, field); return; }
    for (const key of Object.keys(next) as Array<keyof PictureFilter>) if (next[key] === undefined) delete next[key];
    if (next.adjust && !Object.keys(next.adjust).length) delete next.adjust;
    onChange(next.preset || next.effect || next.adjust || next.lut ? next : undefined, field);
  };
  const adjust = (name: FilterControl | 'color', value: number | Vec3Tuple) => change({ adjust: { ...f.adjust, [name]: value } }, name);

  return (
    <>
      <LookFields filter={filter} on={on} onPick={apply} onError={onError} />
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
      <LutFields filter={f} change={change} onError={onError} />
      {on && (
        <Slider label="Strength" value={f.amount ?? 1} min={0} max={1} step={0.01} text={`${Math.round((f.amount ?? 1) * 100)}%`}
          onChange={(v) => change({ amount: v === 1 ? undefined : v }, 'amount')} />
      )}
      {effect && !effect.blends && <p className="mnote">{effect.label} is either on or off: it switches on at 50%.</p>}
      {on && <Segmented size="sm" label="Compare" className="mcompare" value={compare} onChange={onCompare} options={COMPARES} />}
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
