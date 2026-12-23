import React from "react";
import * as KotOR from "@apps/game/KotOR";
import type { CameraFocus, Clip, ClipTrack, MachinimaSequence, RoomEcho, SequenceTrack, Vec3Tuple } from "@apps/game/KotOR";
import { FilterEditor, type FilterCompare } from "./FilterEditor";
import { FocusEditor } from "./FocusEditor";
import { ImageFields, Monitor, MotionFields, PlaceFields, TitleFields } from "./OverlayEditor";
import { EchoFields, GameSoundFields, SoundFields } from "./SoundEditor";
import { ColorField, CommitInput, CommitNumber, NumberField, Section, Segmented, Slider, Switch, TextField } from "./controls";
import { IconCode, IconEye, IconPin, IconPlay, IconSpark, IconTrash } from "./icons";

/**
 * The studio's clip and track tools: a form for the selected clip's fields,
 * one for the selected track, and the parts of these that shots and keys use.
 */

export interface SceneTag { tag: string; kind: string; name: string; count: number }

/** The datalist that tag fields suggest from; render once, with the area's tags. */
export const TAG_LIST_ID = 'machinima-clip-tags';
/** The items the actor of the selected clip can use. */
const ITEM_LIST_ID = 'machinima-item-tags';
/** The same without the named actors, for picking who plays a part. */
const OBJECT_LIST_ID = 'machinima-object-tags';
export const TagList: React.FC<{ tags: SceneTag[]; sequence: MachinimaSequence | null }> = ({ tags, sequence }) => (
  <>
    <datalist id={TAG_LIST_ID}>
      {sequence?.tracks.map((t) => (t.kind === 'actor' && t.name ? <option key={t.id} value={`@${t.name}`}>{`actor \u00b7 ${t.tag}`}</option> : null))}
      <TagOptions tags={tags} />
    </datalist>
    <datalist id={OBJECT_LIST_ID}><TagOptions tags={tags} /></datalist>
  </>
);
const TagOptions: React.FC<{ tags: SceneTag[] }> = ({ tags }) => (
  <>
    {tags.map((t) => (
      <option key={t.tag} value={t.tag}>{[t.name.toLowerCase() === t.kind ? '' : t.name, t.kind, t.count > 1 ? `${t.count} share this tag` : ''].filter(Boolean).join(' \u00b7 ')}</option>
    ))}
  </>
);

const deg = (rad: number) => Math.round((rad * 180) / Math.PI * 10) / 10;
const rad = (d: number) => Math.round(((d * Math.PI) / 180) * 100000) / 100000;

/** A number that may be left out: blank means the default named in the placeholder. */
export const OptionalNumber: React.FC<{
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

const BARS: Array<{ id: string; aspect: number; label: string; hint: string }> = [
  { id: '1.85', aspect: 1.85, label: '1.85', hint: 'Flat widescreen' },
  { id: '2', aspect: 2, label: '2.00', hint: 'Univisium' },
  { id: '2.39', aspect: 2.39, label: '2.39', hint: 'Scope' },
];

const SPEEDS = [0.1, 0.25, 0.5, 1, 2];

export interface ClipEditorProps {
  clip: Clip;
  track: ClipTrack;
  trackName: string;
  sequence: MachinimaSequence;
  /** Change the clip; edits with the same `field` in a row undo as one step. */
  edit: (mutate: (clip: any) => void, field: string) => void;
  onView: () => void;
  /** Try it now (what an actor does). */
  onRun: () => void;
  /** Make it last as long as the shot it starts in, or the whole sequence. */
  onFit: (to: 'shot' | 'sequence') => void;
  onJson: () => void;
  onDelete: () => void;
  /** Just added, so the cursor goes in its words. */
  typing: boolean;
  onTyping: () => void;
  /** The safe margins are drawn while editing. */
  guides: boolean;
  compare: FilterCompare;
  onCompare: (compare: FilterCompare) => void;
  onGuides: (on: boolean) => void;
  onError: (error: unknown) => void;
  /** Where the playhead is. */
  time: number;
  /** Turn a sound down wherever a voice plays over it. */
  onDip: () => void;
  /** Where the controlled character stands now, or null. */
  playerSpot: () => { pos: Vec3Tuple; facing: number } | null;
  /** The echo of the room the camera is in at the playhead, or null. */
  cameraEcho: () => RoomEcho | null;
}

export const ClipEditor: React.FC<ClipEditorProps> = ({ clip, track, trackName, sequence, edit, onView, onRun, onFit, onJson, onDelete, typing, onTyping, compare, onCompare, guides, onGuides, onError, time, onDip, playerSpot, cameraEcho }) => {
  const info = KotOR.CLIP_INFO[clip.type];
  const problems = KotOR.clipProblems(clip, sequence);
  /** Set a field, or remove it when `value` is undefined. */
  const set = (field: string, value: unknown) => edit((x) => { if (value === undefined) delete x[field]; else x[field] = value; }, field);
  const spot = (withFacing: boolean) => {
    const here = playerSpot();
    if (!here) return;
    edit((x) => { x.pos = here.pos; if (withFacing) x.facing = here.facing; }, 'spot');
  };

  const faceMode: 'angle' | 'object' | 'point' = clip.type === 'face'
    ? (typeof clip.toward === 'string' ? 'object' : Array.isArray(clip.toward) ? 'point' : 'angle') : 'angle';
  const castAtPoint = clip.type === 'cast' && Array.isArray(clip.target);
  const anim = clip.type === 'anim' ? KotOR.CLIP_ANIMATIONS.find((a) => a.id === clip.anim) : undefined;
  const items = clip.type === 'useItem' && track.kind === 'actor' ? KotOR.Machinima.actorItems(track) : [];
  const span = KotOR.isSpan(clip) ? clip : null;
  const seconds = KotOR.Machinima.clipSeconds(clip, track);
  /** How long the animation plays when it has no length of its own. */
  const natural = clip.type === 'anim' ? KotOR.Machinima.clipSeconds({ ...clip, length: undefined }, track) : undefined;

  return (
    <>
      <div className="mkeyhead">
        <span className={`mkeyhead-icon clip-${clip.type}`}><IconSpark size={12} /></span>
        <div>
          <div className="mkeyhead-title">{info.label} <em>on {trackName}</em></div>
          <div className="mkeyhead-sub">{seconds === undefined ? `at ${clip.t.toFixed(2)} s` : `${clip.t.toFixed(2)} to ${(clip.t + seconds).toFixed(2)} s`}</div>
        </div>
        {!span && <button type="button" className="mib" title="Run this now, to try it" aria-label="Run this clip now" onClick={onRun}><IconPlay size={13} /></button>}
        <button type="button" className="mib" title="Move the playhead to this clip" aria-label="Move the playhead to this clip" onClick={onView}><IconEye size={14} /></button>
      </div>
      <p className="mnote mclip-hint">{info.hint}.</p>
      {problems.length > 0 && (
        <div className="mclip-problems" role="alert">
          <strong>Needs fixing before it can play</strong>
          <ul>{problems.map((p) => <li key={p}>{p}</li>)}</ul>
        </div>
      )}

      {track.locked && <p className="mnote mclip-hint">Its track is locked. Unlock it on the timeline to change this clip.</p>}
      {track.muted && <p className="mnote mclip-hint">Its track is muted, so takes and previews skip this clip.</p>}

      {(clip.type === 'title' || clip.type === 'image') && <Monitor />}
      <fieldset className="mclip-fields" disabled={track.locked}>
        {clip.type === 'title' && <TitleFields clip={clip} set={set} typing={typing} onTyping={onTyping} />}
        {clip.type === 'image' && <ImageFields clip={clip} set={set} onError={onError} />}
        {(clip.type === 'title' || clip.type === 'image') && <PlaceFields clip={clip} set={set} guides={guides} onGuides={onGuides} />}
        {(clip.type === 'title' || clip.type === 'image') && <MotionFields clip={clip} edit={edit} />}

        {clip.type === 'sound' && <SoundFields clip={clip} sequence={sequence} edit={edit} set={set} onError={onError} time={time} onDip={onDip} />}
        {clip.type === 'gameSound' && <GameSoundFields clip={clip} set={set} />}
        {clip.type === 'roomEcho' && (
          <Section title="Echo">
            <EchoFields echo={clip.echo} cameraEcho={cameraEcho} onChange={(echo, field) => edit((x) => { x.echo = echo; }, `echo:${field}`)} />
            <p className="mnote">Only the game&rsquo;s effects and voices echo; music and the sound tracks don&rsquo;t. The fades ease it in and out.</p>
          </Section>
        )}

        <Section title="Timing">
          <div className="mgrid2">
            <CommitNumber key={`${clip.id}t`} label="Start" unit="s" step={0.1} min={0} value={clip.t} onCommit={(v) => edit((x) => { x.t = v; delete x.whole; }, 't')} />
            {span && <CommitNumber key={`${clip.id}l`} label="Length" unit="s" step={0.5} min={KotOR.MIN_CLIP_SECONDS} value={span.length} onCommit={(v) => edit((x) => KotOR.setClipLength(x, v), 'length')} />}
            {span && <OptionalNumber label="Fade in" unit="s" placeholder="none" min={0} value={span.fadeIn} onChange={(v) => set('fadeIn', v || undefined)} />}
            {span && <OptionalNumber label="Fade out" unit="s" placeholder="none" min={0} value={span.fadeOut} onChange={(v) => set('fadeOut', v || undefined)} />}
          </div>
          {span?.whole && <p className="mnote">It lasts the whole sequence, however long the shots make it. Change its start or length to end that.</p>}
          {span && (
            <div className="mrow">
              <button type="button" className="mbtn mbtn-ghost mbtn-sm mgrow" onClick={() => onFit('shot')} title="Start and end with the shot it starts in">Fit to shot</button>
              <button type="button" className="mbtn mbtn-ghost mbtn-sm mgrow" disabled={span.whole} onClick={() => onFit('sequence')} title="Last from start to end, also when the shots change">Fit to sequence</button>
            </div>
          )}
        </Section>

        {clip.type === 'walkTo' && (
          <Section title="Walk">
            <PointField label="To" value={clip.pos} onChange={(v) => set('pos', v)} onFromCharacter={() => spot(false)} />
            <Switch label="Run" checked={!!clip.run} onChange={(on) => set('run', on || undefined)} />
          </Section>
        )}

        {clip.type === 'move' && (
          <Section title="Place">
            <PointField label="At" value={clip.pos} onChange={(v) => set('pos', v)} onFromCharacter={() => spot(true)} />
            <OptionalNumber label="Facing" unit="°" step={5} placeholder="as is" value={clip.facing === undefined ? undefined : deg(clip.facing)}
              onChange={(v) => set('facing', v === undefined ? undefined : rad(v))} />
          </Section>
        )}

        {clip.type === 'anim' && (
          <Section title="Animation">
            <label className="mfield mfield-wide">
              <span className="mfield-label">Play</span>
              <span className="mfield-box">
                <select value={anim ? String(clip.anim) : 'other'} onChange={(e) => { if (e.target.value !== 'other') set('anim', Number(e.target.value)); }}>
                  <optgroup label="Looping">
                    {KotOR.CLIP_ANIMATIONS.filter((a) => a.loop).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </optgroup>
                  <optgroup label="Once">
                    {KotOR.CLIP_ANIMATIONS.filter((a) => !a.loop).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </optgroup>
                  <option value="other">Other (by number)</option>
                </select>
              </span>
            </label>
            <div className="mgrid3">
              <NumberField label="Number" step={1} min={0} value={clip.anim} onChange={(v) => set('anim', Math.max(0, Math.round(v)))} />
              <OptionalNumber label="Speed" placeholder="1" step={0.1} min={0} value={clip.speed} onChange={(v) => set('speed', v)} />
              <OptionalNumber label="Length" unit="s" placeholder={natural !== undefined ? natural.toFixed(2) : anim && !anim.loop ? 'once' : 'default'} min={0} value={clip.length} onChange={(v) => set('length', v || undefined)} />
            </div>
            <p className="mnote">Length is how long a looping animation keeps playing. Leave it empty to play the animation through once. Numbers from 10000 are the engine&rsquo;s own animation ids.</p>
          </Section>
        )}

        {clip.type === 'flourish' && (
          <Section title="Weapons">
            <OptionalNumber label="Keep drawn" unit="s" placeholder="game default" min={0} value={clip.length} onChange={(v) => set('length', v)} />
          </Section>
        )}

        {clip.type === 'face' && (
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
                <NumberField label="Facing" unit="°" step={5} value={deg(clip.facing ?? 0)} onChange={(v) => set('facing', rad(v))} />
                <button type="button" className="mbtn mbtn-ghost mbtn-sm" onClick={() => { const here = playerSpot(); if (here) set('facing', here.facing); }}
                  title="The way your character faces now"><IconPin size={12} /> Character&rsquo;s facing</button>
              </div>
            )}
            {faceMode === 'object' && <TextField label="Toward" value={String(clip.toward ?? '')} onChange={(v) => set('toward', v)} list={TAG_LIST_ID} mono />}
            {faceMode === 'point' && (
              <PointField label="Toward" value={clip.toward as Vec3Tuple} onChange={(v) => set('toward', v)}
                onFromCharacter={() => { const here = playerSpot(); if (here) set('toward', here.pos); }} />
            )}
            <Switch label="Instant" hint="Snap round instead of turning" checked={!!clip.instant} onChange={(on) => set('instant', on || undefined)} />
          </Section>
        )}

        {clip.type === 'speed' && (
          <Section title="World speed" aside={<span className="mval">{'\u00d7'}{clip.value}</span>}>
            <Segmented size="sm" label="Speed" value={SPEEDS.includes(clip.value) ? clip.value : -1} onChange={(v) => { if (v > 0) set('value', v); }}
              options={[...SPEEDS.map((s) => ({ id: s, label: `\u00d7${s}`, hint: s < 1 ? 'Slow motion' : s === 1 ? 'Normal speed' : 'Fast' })), { id: -1, label: 'Other', disabled: true }]} />
            <NumberField label="Speed" step={0.05} min={0.05} value={clip.value} onChange={(v) => set('value', Math.max(0.05, v))} />
            <p className="mnote">The camera and the clips keep real time. The fades ease the speed in and out.</p>
          </Section>
        )}

        {clip.type === 'solid' && (
          <Section title="Colour">
            <ColorField label="Colour" value={clip.color ?? [0, 0, 0]} onChange={(c) => set('color', c.every((v) => v === 0) ? undefined : c)} />
            <Slider label="Opacity" value={clip.opacity ?? 1} min={0} max={1} step={0.01} text={`${Math.round((clip.opacity ?? 1) * 100)}%`}
              onChange={(v) => set('opacity', v === 1 ? undefined : v)} />
            <p className="mnote">With a fade in, the picture fades to this colour. With a fade out, it comes back from it.</p>
          </Section>
        )}

        {clip.type === 'bars' && (
          <Section title="Bars">
            <Segmented size="sm" label="Shape" value={BARS.find((b) => b.aspect === clip.aspect)?.id ?? 'custom'}
              onChange={(id) => { const bar = BARS.find((b) => b.id === id); if (bar) set('aspect', bar.aspect); }}
              options={[...BARS.map(({ id, label, hint }) => ({ id, label, hint })), { id: 'custom', label: 'Other', disabled: true }]} />
            <NumberField label="Shape" unit=":1" step={0.01} min={0.5} value={clip.aspect} onChange={(v) => set('aspect', Math.max(0.5, v))} />
          </Section>
        )}

        {clip.type === 'filter' && (
          <Section title="Filter">
            <FilterEditor filter={clip.filter} onChange={(filter, field) => edit((x) => { x.filter = filter ?? {}; }, `filter-${field}`)} compare={compare} onCompare={onCompare} onError={onError} />
            <p className="mnote">It replaces the sequence&rsquo;s own filter while it lasts.</p>
          </Section>
        )}

        {clip.type === 'script' && (
          <Section title="Script">
            <TextField label="Script" value={clip.script} onChange={(v) => set('script', v.trim())} placeholder="e.g. k_pend_door" maxLength={16} mono />
          </Section>
        )}

        {clip.type === 'cast' && (
          <Section title="Force power">
            <NumberField label="Power" step={1} min={0} value={clip.spell} onChange={(v) => set('spell', Math.max(0, Math.round(v)))} />
            <p className="mnote">The row in spells.2da, for example 9 is Force Push in K1.</p>
            <Segmented size="sm" label="Target" value={castAtPoint ? 'point' : 'object'} onChange={(mode) => {
              const here = playerSpot();
              set('target', mode === 'point' ? (here?.pos ?? [0, 0, 0]) : 'pc');
            }} options={[{ id: 'object', label: 'Object' }, { id: 'point', label: 'Point' }]} />
            {castAtPoint
              ? <PointField label="At" value={clip.target as Vec3Tuple} onChange={(v) => set('target', v)} onFromCharacter={() => { const here = playerSpot(); if (here) set('target', here.pos); }} />
              : <TextField label="At" value={String(clip.target)} onChange={(v) => set('target', v)} list={TAG_LIST_ID} mono />}
            <Switch label="Instant" hint="Skip the wind-up" checked={!!clip.instant} onChange={(on) => set('instant', on || undefined)} />
          </Section>
        )}

        {(clip.type === 'attack' || clip.type === 'use') && (
          <Section title={clip.type === 'attack' ? 'Attack' : 'Use'}>
            <TextField label={clip.type === 'attack' ? 'Target' : 'Door or placeable'} value={clip.target} onChange={(v) => set('target', v)} list={TAG_LIST_ID} mono />
          </Section>
        )}

        {clip.type === 'useItem' && (
          <Section title="Item">
            <TextField label="Item" value={clip.item} onChange={(v) => set('item', v.trim())} placeholder="its tag, e.g. g_w_fraggren01" list={ITEM_LIST_ID} mono />
            <datalist id={ITEM_LIST_ID}>
              {items.map((i) => <option key={i.tag} value={i.tag}>{i.count > 1 ? `${i.name} \u00b7 ${i.count}` : i.name}</option>)}
            </datalist>
            <TextField label="On" value={clip.target ?? ''} onChange={(v) => set('target', v || undefined)} placeholder="themselves" list={TAG_LIST_ID} mono />
            <p className="mnote">
              {items.length ? 'It is used up, as in the game, so each take needs one.' : `${trackName} carries nothing to use here.`}
            </p>
          </Section>
        )}

        {clip.type === 'conversation' && (
          <Section title="Conversation">
            <TextField label="Dialog" value={clip.dialog ?? ''} onChange={(v) => set('dialog', v.trim() || undefined)} placeholder="the speaker's own" maxLength={16} mono />
            <TextField label="Listener" value={clip.listener ?? ''} onChange={(v) => set('listener', v || undefined)} placeholder="your character" list={TAG_LIST_ID} mono />
            <p className="mnote">{trackName} speaks. For a cutscene&rsquo;s own camera, let the game film the shot.</p>
          </Section>
        )}
      </fieldset>

      <div className="mrow">
        <button type="button" className="mbtn mbtn-ghost mbtn-sm mgrow" onClick={onJson}><IconCode size={12} /> Edit in JSON</button>
        <button type="button" className="mbtn mbtn-danger mbtn-sm" title="Delete clip (Delete)" onClick={onDelete} disabled={track.locked}><IconTrash size={12} /> Delete</button>
      </div>
    </>
  );
};

/** The selected track: its name, whether it plays, can be changed and goes along with the shots and, for an actor, who plays it. */
export const TrackEditor: React.FC<{
  track: SequenceTrack;
  name: string;
  /** The object that plays it is in the area now. */
  here: boolean;
  /** Put the cursor in the name field (Rename was picked from a menu). */
  naming: boolean;
  onNamed: () => void;
  onSet: (patch: { muted?: boolean; locked?: boolean; follow?: boolean }) => void;
  onName: (name: string) => void;
  onRecast: (tag: string) => void;
  onDelete: () => void;
}> = ({ track, name, here, naming, onNamed, onSet, onName, onRecast, onDelete }) => {
  const count = track.kind === 'camera' ? track.shots.length : track.clips.length;
  const what = track.kind === 'camera' ? 'shot' : 'clip';
  const actor = track.kind === 'actor' ? track : null;
  return (
    <>
      <div className="mkeyhead">
        <span className="mkeyhead-icon"><span className={`mtl-swatch is-${track.kind}`} /></span>
        <div>
          <div className="mkeyhead-title">{name}</div>
          <div className="mkeyhead-sub">{count} {what}{count === 1 ? '' : 's'}</div>
        </div>
      </div>
      <Section title={actor ? 'Actor' : 'Track'}>
        <label className="mfield mfield-wide">
          <span className="mfield-label">Name</span>
          <span className="mfield-box"><CommitInput key={track.id} value={track.name ?? ''} placeholder={actor ? 'Name this part' : name} maxLength={40} autoFocus={naming}
            onCommit={(v) => { onNamed(); onName(v); }} onCancel={onNamed} /></span>
        </label>
        {actor && (
          <>
            <label className="mfield mfield-wide">
              <span className="mfield-label">Played by</span>
              <span className="mfield-box"><CommitInput key={track.id} className="mmono" value={actor.tag} list={OBJECT_LIST_ID} onCommit={onRecast} /></span>
            </label>
            {!here && <div className="mclip-problems" role="status">Nobody here has this tag. That is fine if the sequence is for another area, or a script brings them in.</div>}
            <p className="mnote">{actor.name
              ? `Clips and shots call this part @${actor.name}. Change who plays it here, and all of them follow.`
              : 'With a name, clips and shots can point at this part whoever plays it.'}</p>
          </>
        )}
      </Section>
      <Section title="Switches">
        {track.kind !== 'camera' && (
          <>
            <Switch label="Mute" hint="Takes and previews skip its clips" checked={!!track.muted} onChange={(muted) => onSet({ muted })} />
            <Switch label="Follow the shots" hint="Its clips move along when a shot changes" checked={track.follow !== false} onChange={(follow) => onSet({ follow })} />
          </>
        )}
        <Switch label="Lock" hint="What is on it stays as it is" checked={!!track.locked} onChange={(locked) => onSet({ locked })} />
      </Section>
      {track.kind !== 'camera' && (
        <div className="mrow">
          <button type="button" className="mbtn mbtn-danger mbtn-sm" onClick={onDelete}><IconTrash size={12} /> Delete track</button>
        </div>
      )}
    </>
  );
};

/** What a shot or key focuses on: the same as what it is part of, everything sharp, or something of its own. */
export const FocusChoice: React.FC<{
  focus: CameraFocus | null | undefined;
  /** What it has when it is left out, e.g. "the sequence". */
  from: string;
  onChange: (focus: CameraFocus | null | undefined, field: string) => void;
}> = ({ focus, from, onChange }) => (
  <Section title="Focus">
    <Segmented size="sm" label="Focus" value={focus === undefined ? 'same' : focus === null ? 'sharp' : 'own'}
      onChange={(id) => onChange(id === 'same' ? undefined : id === 'sharp' ? null : { tag: 'pc' }, 'mode')}
      options={[
        { id: 'same', label: `As ${from}`, hint: `Whatever ${from} has` },
        { id: 'sharp', label: 'All sharp', hint: 'Nothing is blurred' },
        { id: 'own', label: 'Its own' },
      ]} />
    {focus && <FocusEditor focus={focus} tagList={TAG_LIST_ID} onChange={onChange} />}
  </Section>
);
