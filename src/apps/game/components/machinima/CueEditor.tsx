import React, { useState } from "react";
import * as KotOR from "@apps/game/KotOR";
import type { MachinimaCue, MachinimaCueType, Vec3Tuple } from "@apps/game/KotOR";
import { NumberField, Section, Segmented, Switch } from "./controls";
import { IconCode, IconEye, IconPin, IconPlay, IconPlus, IconSpark, IconTrash } from "./icons";

/**
 * The studio's cue tools: a picker that adds a cue at the playhead, and a
 * form for the selected cue's fields.
 */

export interface SceneTag { tag: string; kind: string; name: string; count: number }

/** The datalist that tag fields suggest from; render once, with the area's tags. */
export const TAG_LIST_ID = 'machinima-cue-tags';
export const TagList: React.FC<{ tags: SceneTag[] }> = ({ tags }) => (
  <datalist id={TAG_LIST_ID}>
    {tags.map((t) => (
      <option key={t.tag} value={t.tag}>{[t.name.toLowerCase() === t.kind ? '' : t.name, t.kind, t.count > 1 ? `${t.count} share this tag` : ''].filter(Boolean).join(' \u00b7 ')}</option>
    ))}
  </datalist>
);

const deg = (rad: number) => Math.round((rad * 180) / Math.PI * 10) / 10;
const rad = (d: number) => Math.round(((d * Math.PI) / 180) * 100000) / 100000;

const TextField: React.FC<{
  label: string; value: string; onChange: (v: string) => void; placeholder?: string; tags?: boolean; maxLength?: number; mono?: boolean;
}> = ({ label, value, onChange, placeholder, tags, maxLength, mono }) => (
  <label className="mfield mfield-wide">
    <span className="mfield-label">{label}</span>
    <span className="mfield-box">
      <input className={mono ? 'mmono' : undefined} value={value} placeholder={placeholder} maxLength={maxLength}
        list={tags ? TAG_LIST_ID : undefined} spellCheck={false} onChange={(e) => onChange(e.target.value)} />
    </span>
  </label>
);

/** A number that may be left out: blank means the default named in the placeholder. */
const OptionalNumber: React.FC<{
  label: string; value: number | undefined; onChange: (v: number | undefined) => void; placeholder: string;
  step?: number; min?: number; unit?: string;
}> = ({ label, value, onChange, placeholder, step = 0.1, min, unit }) => (
  <label className="mfield">
    <span className="mfield-label">{label}</span>
    <span className="mfield-box">
      <input type="number" value={value ?? ''} placeholder={placeholder} step={step} min={min}
        onChange={(e) => {
          if (e.target.value === '') { onChange(undefined); return; }
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(min !== undefined ? Math.max(min, n) : n);
        }} />
      {unit && <span className="mfield-unit">{unit}</span>}
    </span>
  </label>
);

const PointField: React.FC<{ label: string; value: Vec3Tuple; onChange: (v: Vec3Tuple) => void; onFromCharacter?: () => void }> = ({ label, value, onChange, onFromCharacter }) => (
  <>
    <div className="mrow mrow-between">
      <span className="mfield-label">{label}</span>
      {onFromCharacter && (
        <button type="button" className="mbtn mbtn-ghost mbtn-sm" onClick={onFromCharacter} title="Where your character stands now">
          <IconPin size={12} /> Character&rsquo;s spot
        </button>
      )}
    </div>
    <div className="mgrid3">
      {(['X', 'Y', 'Z'] as const).map((axis, i) => (
        <NumberField key={axis} label={axis} unit="m" step={0.1} value={value[i]}
          onChange={(v) => { const next = [...value] as Vec3Tuple; next[i] = v; onChange(next); }} />
      ))}
    </div>
  </>
);

const toHex = (c: Vec3Tuple) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const fromHex = (hex: string): Vec3Tuple => {
  const n = parseInt(hex.slice(1), 16);
  const r3 = (v: number) => Math.round((v / 255) * 1000) / 1000;
  return [r3((n >> 16) & 255), r3((n >> 8) & 255), r3(n & 255)];
};

const BARS: Array<{ id: string; aspect: number | null; label: string; hint: string }> = [
  { id: 'off', aspect: null, label: 'Off', hint: 'Remove the bars' },
  { id: '1.85', aspect: 1.85, label: '1.85', hint: 'Flat widescreen' },
  { id: '2', aspect: 2, label: '2.00', hint: 'Univisium' },
  { id: '2.39', aspect: 2.39, label: '2.39', hint: 'Scope' },
];

const SPEEDS = [0.1, 0.25, 0.5, 1, 2];

export interface CueEditorProps {
  cue: MachinimaCue;
  /** Change the cue; edits with the same `field` in a row undo as one step. */
  edit: (mutate: (cue: any) => void, field: string) => void;
  onView: () => void;
  onRun: () => void;
  onJson: () => void;
  onDelete: () => void;
  /** Where the controlled character stands now, or null. */
  playerSpot: () => { pos: Vec3Tuple; facing: number } | null;
}

export const CueEditor: React.FC<CueEditorProps> = ({ cue, edit, onView, onRun, onJson, onDelete, playerSpot }) => {
  const info = KotOR.CUE_INFO[cue.type];
  const problems = KotOR.cueProblems(cue);
  const c = cue as any;
  /** Set a field, or remove it when `value` is undefined. */
  const set = (field: string, value: unknown) => edit((x) => { if (value === undefined) delete x[field]; else x[field] = value; }, field);
  const spot = (withFacing: boolean) => {
    const here = playerSpot();
    if (!here) return;
    edit((x) => { x.pos = here.pos; if (withFacing) x.facing = here.facing; }, 'spot');
  };

  const tagField = (label = 'Object', placeholder = 'pc') => (
    <TextField label={label} value={c.tag ?? ''} onChange={(v) => set('tag', v)} placeholder={placeholder} tags mono />
  );

  const faceMode: 'angle' | 'object' | 'point' = cue.type === 'face'
    ? (typeof cue.toward === 'string' ? 'object' : Array.isArray(cue.toward) ? 'point' : 'angle') : 'angle';
  const castAtPoint = cue.type === 'cast' && Array.isArray(cue.target);
  const anim = cue.type === 'anim' ? KotOR.CUE_ANIMATIONS.find((a) => a.id === cue.anim) : undefined;

  return (
    <>
      <div className="mkeyhead">
        <span className={`mkeyhead-icon cue-${cue.type}`}><IconSpark size={12} /></span>
        <div>
          <div className="mkeyhead-title">{info.label} cue</div>
          <div className="mkeyhead-sub">at {cue.t.toFixed(2)} s</div>
        </div>
        <button type="button" className="mib" title="Run this cue now, to try it" aria-label="Run this cue now" onClick={onRun}><IconPlay size={13} /></button>
        <button type="button" className="mib" title="Move the playhead to this cue" aria-label="Move the playhead to this cue" onClick={onView}><IconEye size={14} /></button>
      </div>
      <p className="mnote mcue-hint">{info.hint}.</p>
      {problems.length > 0 && (
        <div className="mcue-problems" role="alert">
          <strong>Needs fixing before it can play</strong>
          <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      )}

      <Section title="When and who">
        <NumberField label="Time" unit="s" step={0.1} min={0} value={cue.t} onChange={(v) => set('t', Math.max(0, Math.round(v * 1000) / 1000))} />
        {cue.type === 'lookAtTag' ? (
          <>
            <Switch label="Hand aim back to the keys" checked={cue.tag === null} onChange={(on) => set('tag', on ? null : 'pc')} />
            {cue.tag !== null && tagField('Look at')}
          </>
        ) : info.tagged && tagField(cue.type === 'conversation' ? 'Speaker' : cue.type === 'script' ? 'Caller' : 'Object')}
      </Section>

      {cue.type === 'walkTo' && (
        <Section title="Walk">
          <PointField label="To" value={cue.pos} onChange={(v) => set('pos', v)} onFromCharacter={() => spot(false)} />
          <Switch label="Run" checked={!!cue.run} onChange={(on) => set('run', on || undefined)} />
        </Section>
      )}

      {cue.type === 'move' && (
        <Section title="Place">
          <PointField label="At" value={cue.pos} onChange={(v) => set('pos', v)} onFromCharacter={() => spot(true)} />
          <OptionalNumber label="Facing" unit="°" step={5} placeholder="as is" value={cue.facing === undefined ? undefined : deg(cue.facing)}
            onChange={(v) => set('facing', v === undefined ? undefined : rad(v))} />
        </Section>
      )}

      {cue.type === 'anim' && (
        <Section title="Animation">
          <label className="mfield mfield-wide">
            <span className="mfield-label">Play</span>
            <span className="mfield-box">
              <select value={anim ? String(cue.anim) : 'other'} onChange={(e) => { if (e.target.value !== 'other') set('anim', Number(e.target.value)); }}>
                <optgroup label="Looping">
                  {KotOR.CUE_ANIMATIONS.filter((a) => a.loop).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </optgroup>
                <optgroup label="Once">
                  {KotOR.CUE_ANIMATIONS.filter((a) => !a.loop).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </optgroup>
                <option value="other">Other (by number)</option>
              </select>
            </span>
          </label>
          <div className="mgrid3">
            <NumberField label="Number" step={1} min={0} value={cue.anim} onChange={(v) => set('anim', Math.max(0, Math.round(v)))} />
            <OptionalNumber label="Speed" placeholder="1" step={0.1} min={0} value={cue.speed} onChange={(v) => set('speed', v)} />
            <OptionalNumber label="Hold" unit="s" placeholder={anim && !anim.loop ? 'once' : 'default'} min={0} value={cue.duration} onChange={(v) => set('duration', v)} />
          </div>
          <p className="mnote">Hold is how long a looping animation keeps playing. Numbers from 10000 are the engine&rsquo;s own animation ids.</p>
        </Section>
      )}

      {cue.type === 'flourish' && (
        <Section title="Weapons">
          <OptionalNumber label="Keep drawn" unit="s" placeholder="game default" min={0} value={cue.hold} onChange={(v) => set('hold', v)} />
        </Section>
      )}

      {cue.type === 'face' && (
        <Section title="Turn">
          <Segmented size="sm" label="Turn toward" value={faceMode} onChange={(mode) => edit((x) => {
            delete x.facing; delete x.toward;
            const here = playerSpot();
            if (mode === 'angle') x.facing = here?.facing ?? 0;
            else if (mode === 'object') x.toward = 'pc';
            else x.toward = here?.pos ?? [0, 0, 0];
          }, 'faceMode')} options={[
            { id: 'angle', label: 'Angle', hint: 'A fixed direction' },
            { id: 'object', label: 'Object', hint: 'Toward another object' },
            { id: 'point', label: 'Point', hint: 'Toward a spot' },
          ]} />
          {faceMode === 'angle' && (
            <div className="mrow">
              <NumberField label="Facing" unit="°" step={5} value={deg(cue.facing ?? 0)} onChange={(v) => set('facing', rad(v))} />
              <button type="button" className="mbtn mbtn-ghost mbtn-sm" onClick={() => { const here = playerSpot(); if (here) set('facing', here.facing); }}
                title="The way your character faces now"><IconPin size={12} /> Character&rsquo;s facing</button>
            </div>
          )}
          {faceMode === 'object' && <TextField label="Toward" value={String(cue.toward ?? '')} onChange={(v) => set('toward', v)} tags mono />}
          {faceMode === 'point' && (
            <PointField label="Toward" value={cue.toward as Vec3Tuple} onChange={(v) => set('toward', v)}
              onFromCharacter={() => { const here = playerSpot(); if (here) set('toward', here.pos); }} />
          )}
          <Switch label="Instant" hint="Snap round instead of turning" checked={!!cue.instant} onChange={(on) => set('instant', on || undefined)} />
        </Section>
      )}

      {cue.type === 'timeScale' && (
        <Section title="World speed" aside={<span className="mval">{'\u00d7'}{cue.value}</span>}>
          <Segmented size="sm" label="Speed" value={SPEEDS.includes(cue.value) ? cue.value : -1} onChange={(v) => { if (v > 0) set('value', v); }}
            options={[...SPEEDS.map((s) => ({ id: s, label: `\u00d7${s}`, hint: s < 1 ? 'Slow motion' : s === 1 ? 'Normal speed' : 'Fast' })), { id: -1, label: 'Other', disabled: true }]} />
          <div className="mgrid2">
            <NumberField label="Speed" step={0.05} min={0.05} value={cue.value} onChange={(v) => set('value', Math.max(0.05, v))} />
            <OptionalNumber label="Ramp" unit="s" placeholder="cut" min={0} value={cue.ramp} onChange={(v) => set('ramp', v)} />
          </div>
        </Section>
      )}

      {cue.type === 'fade' && (
        <Section title="Fade">
          <Segmented size="sm" label="Direction" value={cue.dir} onChange={(v) => set('dir', v)} options={[
            { id: 'out', label: 'Out', hint: 'To the colour' },
            { id: 'in', label: 'In', hint: 'Back to the picture' },
          ]} />
          <div className="mgrid2">
            <OptionalNumber label="Length" unit="s" placeholder="1" min={0} value={cue.duration} onChange={(v) => set('duration', v)} />
            <label className="mfield">
              <span className="mfield-label">Colour</span>
              <span className="mfield-box"><input type="color" value={toHex(cue.color ?? [0, 0, 0])}
                onChange={(e) => { const col = fromHex(e.target.value); set('color', col.every((v) => v === 0) ? undefined : col); }} /></span>
            </label>
          </div>
        </Section>
      )}

      {cue.type === 'letterbox' && (
        <Section title="Bars">
          <Segmented size="sm" label="Shape" value={BARS.find((b) => b.aspect === cue.aspect)?.id ?? 'custom'}
            onChange={(id) => { const bar = BARS.find((b) => b.id === id); if (bar) set('aspect', bar.aspect); }}
            options={[...BARS.map(({ id, label, hint }) => ({ id, label, hint })), { id: 'custom', label: 'Other', disabled: true }]} />
          <div className="mgrid2">
            {cue.aspect !== null && <NumberField label="Shape" unit=":1" step={0.01} min={0.5} value={cue.aspect} onChange={(v) => set('aspect', Math.max(0.5, v))} />}
            <OptionalNumber label="Length" unit="s" placeholder="0.75" min={0} value={cue.duration} onChange={(v) => set('duration', v)} />
          </div>
        </Section>
      )}

      {cue.type === 'lookAtTag' && (
        <Section title="Aim">
          <div className="mgrid2">
            <OptionalNumber label="Blend" unit="s" placeholder="0.75" min={0} value={cue.blend} onChange={(v) => set('blend', v)} />
            {cue.tag !== null && (
              <OptionalNumber label="Raise aim" unit="m" placeholder="0" step={0.1} value={cue.offset?.[2]}
                onChange={(v) => set('offset', v ? [cue.offset?.[0] ?? 0, cue.offset?.[1] ?? 0, v] : undefined)} />
            )}
          </div>
        </Section>
      )}

      {cue.type === 'script' && (
        <Section title="Script">
          <TextField label="Script" value={cue.script} onChange={(v) => set('script', v.trim())} placeholder="e.g. k_pend_door" maxLength={16} mono />
        </Section>
      )}

      {cue.type === 'cast' && (
        <Section title="Force power">
          <NumberField label="Power" step={1} min={0} value={cue.spell} onChange={(v) => set('spell', Math.max(0, Math.round(v)))} />
          <p className="mnote">The row in spells.2da, for example 9 is Force Push in K1.</p>
          <Segmented size="sm" label="Target" value={castAtPoint ? 'point' : 'object'} onChange={(mode) => {
            const here = playerSpot();
            set('target', mode === 'point' ? (here?.pos ?? [0, 0, 0]) : 'pc');
          }} options={[{ id: 'object', label: 'Object' }, { id: 'point', label: 'Point' }]} />
          {castAtPoint
            ? <PointField label="At" value={cue.target as Vec3Tuple} onChange={(v) => set('target', v)} onFromCharacter={() => { const here = playerSpot(); if (here) set('target', here.pos); }} />
            : <TextField label="At" value={String(cue.target)} onChange={(v) => set('target', v)} tags mono />}
          <Switch label="Instant" hint="Skip the wind-up" checked={!!cue.instant} onChange={(on) => set('instant', on || undefined)} />
        </Section>
      )}

      {(cue.type === 'attack' || cue.type === 'use') && (
        <Section title={cue.type === 'attack' ? 'Attack' : 'Use'}>
          <TextField label={cue.type === 'attack' ? 'Target' : 'Door or placeable'} value={cue.target} onChange={(v) => set('target', v)} tags mono />
        </Section>
      )}

      {cue.type === 'conversation' && (
        <Section title="Conversation">
          <TextField label="Dialog" value={cue.dialog ?? ''} onChange={(v) => set('dialog', v.trim() || undefined)} placeholder="the speaker's own" maxLength={16} mono />
          <TextField label="Listener" value={cue.listener ?? ''} onChange={(v) => set('listener', v || undefined)} placeholder="your character" tags mono />
        </Section>
      )}

      <div className="mrow">
        <button type="button" className="mbtn mbtn-ghost mbtn-sm mgrow" onClick={onJson}><IconCode size={12} /> Edit in JSON</button>
        <button type="button" className="mbtn mbtn-danger mbtn-sm" title="Delete cue (Delete)" onClick={onDelete}><IconTrash size={12} /> Delete</button>
      </div>
    </>
  );
};

/** Pick a cue type and add it at the playhead. */
export const NewCue: React.FC<{ at: number; onAdd: (type: MachinimaCueType) => void; disabled?: boolean }> = ({ at, onAdd, disabled }) => {
  const [type, setType] = useState<MachinimaCueType>('anim');
  return (
    <>
      <div className="mrow">
        <label className="mfield mgrow">
          <span className="mfield-label">Type</span>
          <span className="mfield-box">
            <select value={type} onChange={(e) => setType(e.target.value as MachinimaCueType)}>
              {KotOR.CUE_TYPES.map((t) => <option key={t} value={t}>{KotOR.CUE_INFO[t].label}</option>)}
            </select>
          </span>
        </label>
        <button type="button" className="mbtn mbtn-ghost mbtn-sm" disabled={disabled} onClick={() => onAdd(type)}
          title={`Add ${/^[aeiou]/i.test(KotOR.CUE_INFO[type].label) ? 'an' : 'a'} ${KotOR.CUE_INFO[type].label.toLowerCase()} cue at ${at.toFixed(2)} s`}>
          <IconPlus size={12} /> Add at {at.toFixed(1)} s
        </button>
      </div>
      <p className="mnote">{KotOR.CUE_INFO[type].hint}. Move the playhead first to place it.</p>
    </>
  );
};
