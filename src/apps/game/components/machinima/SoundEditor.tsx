import React, { useEffect, useMemo, useRef, useState } from "react";
import * as KotOR from "@apps/game/KotOR";
import type { GameSound, GameSoundClip, MachinimaSequence, RoomEcho, SoundClip, SoundKind } from "@apps/game/KotOR";
import { CommitNumber, IconButton, NumberField, Section, Segmented, Slider, Switch, TextField } from "./controls";
import { IconPlay, IconPlus, IconStop, IconTrash, IconUpload } from "./icons";

/** The settings of the clips on a sound track, with a list to pick a sound of the game or a file of one's own from, and a sound's shape and volume line for the timeline. */

/** Draw again when a sound has loaded, or starts or stops being listened to. */
export function useSounds(): void {
  const [, redraw] = useState(0);
  useEffect(() => KotOR.onSounds(() => redraw((n) => n + 1)), []);
}

const time = (seconds: number) => {
  const tenths = Math.round(seconds * 10);
  return `${Math.floor(tenths / 600)}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`;
};

const KINDS: Array<{ id: SoundKind; label: string; hint?: string }> = [
  { id: 'music', label: 'Music' }, { id: 'effects', label: 'Effects' }, { id: 'voices', label: 'Voices' }, { id: 'own', label: 'Yours', hint: 'Sound files you have added' },
];
/** As many of them as are listed at once. */
const LISTED = 100;
/** The list last looked at, for the next clip. */
let lastKind: SoundKind = 'music';

const Listen: React.FC<{ sound: string; from?: number; volume?: number; seconds?: number; loop?: boolean }> = ({ sound, ...options }) => {
  const on = KotOR.listeningTo() === sound.toLowerCase();
  return (
    <IconButton title={on ? 'Stop' : `Listen to ${sound}`} active={on} onClick={() => { if (on) KotOR.stopListening(); else void KotOR.listenTo(sound, options); }}>
      {on ? <IconStop size={12} /> : <IconPlay size={12} />}
    </IconButton>
  );
};

const SOUND_ACCEPT = `audio/*,${KotOR.SOUND_FILES.map((type) => `.${type}`).join(',')}`;

/** Add a sound file of one's own. */
const AddFile: React.FC<{ onAdded: (sound: string) => void; onError: (error: unknown) => void }> = ({ onAdded, onError }) => {
  const [adding, setAdding] = useState('');
  const add = (file?: File) => {
    if (!file) return;
    setAdding(file.name);
    KotOR.addSound(file).then(onAdded, onError).then(() => setAdding(''));
  };
  return (
    <div className="mrow">
      <label className="mbtn mbtn-ghost mbtn-sm mgrow" title="MP3, WAV, OGG, M4A or FLAC. It stays in this browser. You can also drop files on the timeline">
        <IconUpload size={12} /> {adding ? `Adding ${adding}\u2026` : 'Add a sound file'}
        <input type="file" accept={SOUND_ACCEPT} disabled={!!adding} hidden onChange={(e) => { add(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
    </div>
  );
};

/** Find a sound of the game, or one of one's own, listen to it and pick it. */
const SoundPicker: React.FC<{ sounds: GameSound[] | null; value: string; onPick: (sound: string) => void; onAdded: (sound: string) => void; onRemove: (sound: string) => void; onError: (error: unknown) => void }> = ({ sounds, value, onPick, onAdded, onRemove, onError }) => {
  const [kind, setKind] = useState<SoundKind>(() => sounds?.find((s) => s.name.toLowerCase() === value.toLowerCase())?.kind ?? lastKind);
  const [query, setQuery] = useState('');
  const found = useMemo(() => KotOR.findSounds(sounds ?? [], kind, query), [sounds, kind, query]);
  // Only some games say in their talk table which line a file is.
  const worded = useMemo(() => !!sounds && sounds.filter((s) => s.kind === 'voices' && s.about).length > 100, [sounds]);
  return (
    <>
      <Segmented size="sm" label="Kind of sound" value={kind} options={KINDS} onChange={(k) => { lastKind = k; setKind(k); }} />
      <TextField label="Find" value={query} onChange={setQuery} placeholder={kind === 'own' ? 'part of a name' : kind !== 'voices' ? 'a name or a place' : worded ? 'a name, or words that are said' : 'part of a name, such as atton'} />
      {kind === 'own' && <AddFile onAdded={onAdded} onError={onError} />}
      {!sounds ? <p className="mnote">Listing the game&rsquo;s sounds&hellip;</p> : found.length ? (
        <ul className="msound-list" aria-label="Sounds">
          {found.slice(0, LISTED).map(({ name, about }) => (
            <li key={name} className={name.toLowerCase() === value.toLowerCase() ? 'is-on' : ''}>
              <Listen sound={name} />
              <button type="button" className="msound-pick" title={about ? `${name}: ${about}` : name} onClick={() => onPick(name)}><span>{name}</span>{about && <em>{about}</em>}</button>
              {kind === 'own' && <IconButton title={`Remove ${name} from this browser. Clips that use it go silent`} onClick={() => onRemove(name)}><IconTrash size={12} /></IconButton>}
            </li>
          ))}
        </ul>
      ) : kind === 'own' && !query ? <p className="mnote">None yet. Files you add stay in this browser, so keep the originals.</p> : <p className="mnote">No {kind === 'own' ? 'file of yours' : kind === 'music' ? 'music' : kind === 'voices' ? 'voice line' : 'effect'} matches that.</p>}
      {found.length > LISTED && <p className="mnote">{(found.length - LISTED).toLocaleString()} more. Type to narrow it down.</p>}
    </>
  );
};

export const SoundFields: React.FC<{
  clip: SoundClip;
  sequence: MachinimaSequence;
  edit: (mutate: (clip: any) => void, field: string) => void;
  set: (field: string, value: unknown) => void;
  onError: (error: unknown) => void;
  /** Where the playhead is. */
  time: number;
  /** Turn it down wherever a voice plays over it. */
  onDip: () => void;
}> = ({ clip, sequence, edit, set, onError, time: playhead, onDip }) => {
  useSounds();
  const [sounds, setSounds] = useState<GameSound[] | null>(null);
  const [picking, setPicking] = useState(!clip.sound);
  const [loading, setLoading] = useState('');
  const wanted = useRef('');
  const here = useRef(true);
  const list = () => Promise.all([KotOR.gameSounds(), KotOR.ownSounds()]).then(([game, own]) => { if (here.current) setSounds([...game, ...own]); }, onError);
  useEffect(() => {
    here.current = true;
    void list();
    return () => { here.current = false; wanted.current = ''; KotOR.stopListening(); };
  }, []);

  const shape = KotOR.soundShape(clip.sound);
  const own = KotOR.isOwnSound(clip.sound);
  const missing = own && shape === null;
  const about = sounds?.find((s) => s.name === clip.sound.toLowerCase())?.about;
  const from = clip.from ?? 0;
  const volume = clip.volume ?? 1;
  const room = KotOR.filmEnd(sequence) - clip.t;
  /** All there is of a file from a point on, up to the end of the sequence. */
  const lasting = (seconds: number) => Math.max(KotOR.MIN_CLIP_SECONDS, room > KotOR.MIN_CLIP_SECONDS ? Math.min(seconds, room) : seconds);

  const choose = async (sound: string) => {
    wanted.current = sound;
    setLoading(sound);
    const buffer = await KotOR.loadSound(sound);
    if (wanted.current !== sound) return;
    setLoading('');
    if (!buffer) { onError(new Error(`${sound} could not be loaded`)); return; }
    edit((x: SoundClip) => {
      // A new clip lasts as long as its sound; one that had a sound keeps its length, if there is that much.
      if (!x.sound) x.length = Math.round(lasting(buffer.duration) * 1000) / 1000;
      else if (!x.loop && !x.whole) x.length = Math.min(x.length, Math.round(buffer.duration * 1000) / 1000);
      if (x.sound.toLowerCase() !== sound.toLowerCase()) { delete x.from; delete x.points; delete x.voice; }
      x.sound = sound;
    }, 'sound');
    setPicking(false);
  };

  /** A file just added is the one wanted, and is on the list from now on. */
  const added = (sound: string) => { void list(); void choose(sound); };
  const points = clip.points ?? [];
  const under = KotOR.fileTime(clip, playhead);
  const inside = playhead >= clip.t && playhead <= clip.t + clip.length;

  return (
    <>
    <Section title="Sound">
      {clip.sound && (
        <div className="msound">
          <Listen sound={clip.sound} from={from} volume={volume} seconds={clip.length} loop={clip.loop} />
          <div>
            <strong title={clip.sound}>{clip.sound}</strong>
            <span className="msound-about">{shape ? `${time(shape.duration)}${about ? ` \u00b7 ${about}` : ''}` : shape === null ? (own ? 'Missing' : 'This game has no such sound') : 'Loading\u2026'}</span>
          </div>
          <button type="button" className="mbtn mbtn-ghost mbtn-sm" aria-expanded={picking} onClick={() => setPicking(!picking)}>{picking ? 'Close' : 'Change'}</button>
        </div>
      )}
      {missing && (
        <>
          <div className="mclip-problems" role="alert">This browser has no file called {clip.sound}. Add it again, or pick another sound.</div>
          {!picking && <AddFile onAdded={added} onError={onError} />}
        </>
      )}
      {picking && <SoundPicker key={sounds ? 'ready' : 'listing'} sounds={sounds} value={clip.sound} onPick={(sound) => { void choose(sound); }} onAdded={added}
        onRemove={(sound) => { KotOR.removeSound(sound).then(list, onError); }} onError={onError} />}
      {loading && <p className="mnote" role="status">Loading {loading}&hellip;</p>}
      {clip.sound && (
        <>
          <Slider label="Volume" hint="100% is as loud as the file" value={volume} min={0} max={2} step={0.01} text={`${Math.round(volume * 100)}%`} onChange={(v) => set('volume', v === 1 ? undefined : v)} />
          <div className="mrow">
            <CommitNumber key={`${clip.id}f`} label="Start in the file" unit="s" step={0.1} min={0} max={shape ? Math.max(0, Math.floor((shape.duration - KotOR.MIN_CLIP_SECONDS) * 1000) / 1000) : undefined}
              value={from} onCommit={(v) => edit((x: SoundClip) => {
                if (v) x.from = v; else delete x.from;
                if (shape && !x.loop && !x.whole) x.length = Math.min(x.length, Math.round((shape.duration - v) * 1000) / 1000);
              }, 'from')} />
            <button type="button" className="mbtn mbtn-ghost mbtn-sm" disabled={!shape} title="Last until the file ends, or the sequence does"
              onClick={() => edit((x) => KotOR.setClipLength(x, lasting(shape!.duration - from)), 'file')}>To the end of the file</button>
          </div>
          <Switch label="Loop" hint="Start over when the file ends" checked={!!clip.loop} onChange={(on) => set('loop', on || undefined)} />
          {shape && !clip.loop && from + clip.length > shape.duration + 0.01 && <p className="mnote">The file ends {(from + clip.length - shape.duration).toFixed(1)} s before the clip does.</p>}
          {own && <Switch label="Someone speaks in it" hint="Music can then dip under it" checked={!!clip.voice} onChange={(on) => set('voice', on || undefined)} />}
        </>
      )}
    </Section>
    {clip.sound && (
      <Section title="Volume line" aside={points.length ? <button type="button" className="mbtn mbtn-ghost mbtn-sm" onClick={() => set('points', undefined)}>Clear</button> : undefined}>
        {points.length > 0 && (
          <ul className="mpoints" aria-label="Volume points">
            {points.map((point, i) => (
              <li key={i}>
                <CommitNumber label="At" unit="s" step={0.1} min={0} value={clip.t + point.at - from} onCommit={(t) => edit((x: SoundClip) => KotOR.moveVolumePoint(x, i, KotOR.fileTime(x, t), point.level), `point-at${i}`)} />
                <NumberField label="Level" unit="%" step={5} min={0} max={100} value={Math.round(point.level * 100)} onChange={(v) => edit((x: SoundClip) => KotOR.moveVolumePoint(x, i, point.at, v / 100), `point-level${i}`)} />
                <IconButton title="Delete this point" onClick={() => edit((x: SoundClip) => KotOR.removeVolumePoint(x, i), 'point-delete')}><IconTrash size={12} /></IconButton>
              </li>
            ))}
          </ul>
        )}
        <div className="mrow">
          <button type="button" className="mbtn mbtn-ghost mbtn-sm mgrow" disabled={!inside} title={inside ? 'Where the playhead is' : 'Move the playhead onto the clip first'}
            onClick={() => edit((x: SoundClip) => { KotOR.addVolumePoint(x, under); }, 'point-add')}><IconPlus size={12} /> Add point</button>
          <button type="button" className="mbtn mbtn-ghost mbtn-sm mgrow" title="Turn it down wherever a voice on the sound tracks plays over it" onClick={onDip}>Dip under voices</button>
        </div>
        <p className="mnote">{points.length ? 'Levels are a part of the volume above. Points stay on the same moment of the sound when you trim or move the clip.' : 'Drag the line on the timeline to change the volume along the way.'} Dipping can&rsquo;t hear lines the game speaks by itself.</p>
      </Section>
    )}
    </>
  );
};

const PARTS: Array<{ id: KotOR.GameSoundPart; label: string; hint: string }> = [
  { id: 'music', label: 'Music', hint: 'Area, battle and conversation music' },
  { id: 'ambience', label: 'Ambience', hint: 'Wind, machinery and other looping sounds of the area' },
  { id: 'effects', label: 'Effects', hint: 'Footsteps, weapons, doors, the interface' },
  { id: 'voices', label: 'Voices', hint: 'Speech in conversations and in combat' },
];

export const GameSoundFields: React.FC<{ clip: GameSoundClip; set: (field: string, value: unknown) => void }> = ({ clip, set }) => (
  <Section title="How loud the game is">
    {PARTS.map(({ id, label, hint }) => (
      <Slider key={id} label={label} hint={hint} value={clip[id] ?? 1} min={0} max={1} step={0.01} text={clip[id] === 0 ? 'Off' : `${Math.round((clip[id] ?? 1) * 100)}%`}
        onChange={(v) => set(id, v === 1 ? undefined : v)} />
    ))}
    <p className="mnote">Only the game&rsquo;s own sound: what is on the sound tracks keeps its volume. A movie keeps its sound too.</p>
  </Section>
);

/** Marks a room in the picker's values, beside the numbers of the echoes. */
const ROOM = 'room:';

/**
 * Picks an echo: none, one of the game's, or that of a room of the area.
 * With `optional` it can also be left to the game.
 */
export const EchoFields: React.FC<{
  echo: RoomEcho | undefined;
  optional?: boolean;
  onChange: (echo: RoomEcho | undefined, field: string) => void;
  /** The echo of the room that the camera is in at the playhead. */
  cameraEcho: () => RoomEcho | null;
}> = ({ echo, optional, onChange, cameraEcho }) => {
  const [missed, setMissed] = useState(false);
  const rooms = KotOR.roomEchoes();
  const echoes = KotOR.gameEchoes();
  const pick = (next: RoomEcho | undefined) => {
    setMissed(false);
    onChange(next && next.type !== 'none' && echo?.amount !== undefined ? { ...next, amount: echo.amount } : next, 'type');
  };
  const known = !echo || echo.type === 'none' || (echo.room ? rooms.some((r) => r.room === echo.room && r.type === echo.type) : echoes.some((e) => e.type === echo.type));
  const value = !echo ? '' : !known ? 'other' : echo.type === 'none' ? 'none' : echo.room ? ROOM + echo.room : String(echo.type);
  const amount = echo?.amount ?? 1;
  return (
    <>
      <label className="mfield mfield-wide">
        <span className="mfield-label">Sounds like</span>
        <span className="mfield-box">
          <select value={value} onChange={(e) => {
            const id = e.target.value;
            pick(id === '' ? undefined : id === 'none' ? { type: 'none' } : id.startsWith(ROOM) ? rooms.find((r) => ROOM + r.room === id) : { type: Number(id) });
          }}>
            {optional && <option value="">The game&rsquo;s own</option>}
            <option value="none">No echo</option>
            {!known && <option value="other" disabled>{echo!.room ? `${echo!.room} (another area)` : KotOR.echoName(echo!.type as number)}</option>}
            <optgroup label="Kinds of place">
              {echoes.map((e) => <option key={e.type} value={e.type}>{e.label}</option>)}
            </optgroup>
            {rooms.length > 0 && (
              <optgroup label="Rooms here">
                {rooms.map((r) => <option key={r.room} value={ROOM + r.room}>{`${r.room} (${KotOR.echoName(r.type as number)})`}</option>)}
              </optgroup>
            )}
          </select>
        </span>
      </label>
      <button type="button" className="mbtn mbtn-ghost mbtn-sm" title="Take the echo of the room the camera is in at the playhead. It stays that one when the camera moves on"
        onClick={() => { const here = cameraEcho(); if (here) pick(here); else setMissed(true); }}>Use the camera&rsquo;s room</button>
      {missed && <p className="mnote">The camera isn&rsquo;t inside a room there.</p>}
      {echo && echo.type !== 'none' && (
        <Slider label="Amount" hint="How loud the echo is; 100% is as the game plays it" value={amount} min={0} max={KotOR.MAX_ECHO} step={0.05} text={`${Math.round(amount * 100)}%`}
          onChange={(v) => { const { amount: _was, ...rest } = echo; onChange(v === 1 ? rest : { ...rest, amount: v }, 'amount'); }} />
      )}
      {!KotOR.AudioEngine.echoAllowed() && <p className="mnote">Echo is turned off in the game&rsquo;s sound options, so none is heard.</p>}
    </>
  );
};

/** How loud the part of a sound that a clip plays is, drawn over its whole width. */
export const Waveform: React.FC<{ clip: SoundClip; width: number }> = ({ clip, width }) => {
  const shape = clip.sound ? KotOR.soundShape(clip.sound) : null;
  const { from = 0, length, loop, volume = 1, points } = clip;
  const columns = Math.max(1, Math.min(1500, Math.ceil(width / 2)));
  const path = useMemo(() => {
    if (!shape) return '';
    const { peaks, duration } = shape;
    const step = (length / columns) * KotOR.PEAKS_PER_SECOND;
    let d = '';
    for (let i = 0; i < columns; i++) {
      const at = KotOR.soundOffset({ from, loop }, (i * length) / columns, duration);
      if (at === null) break;
      const first = Math.floor(at * KotOR.PEAKS_PER_SECOND);
      let peak = 0;
      for (let p = first; p < first + Math.max(1, step) && p < peaks.length; p++) peak = Math.max(peak, peaks[p]);
      const h = Math.max(0.02, Math.min(1, peak * volume * KotOR.volumeAt(points, from + (i * length) / columns)));
      d += `M${i} ${(1 - h).toFixed(3)}h1v${(2 * h).toFixed(3)}h-1z`;
    }
    return d;
  }, [shape, from, length, loop, volume, points, columns]);
  return path ? <svg className="mtl-wave" viewBox={`0 0 ${columns} 2`} preserveAspectRatio="none" aria-hidden="true"><path d={path} fill="currentColor" /></svg> : null;
};

/** Room above and below the volume line, in pixels. */
const LINE_PAD = 4;

/** The level at a height in a clip that is `height` pixels high. */
export const levelAt = (y: number, height: number): number => Math.max(0, Math.min(1, 1 - (y - LINE_PAD) / (height - 2 * LINE_PAD)));

/**
 * The volume line over a sound clip, with its points. Drag a point to move
 * it, and the line itself to add one; a double click deletes one.
 */
export const VolumeLine: React.FC<{
  clip: SoundClip; width: number; height: number; canEdit: boolean;
  onHold: (e: React.PointerEvent, index: number | null) => void;
  onDelete: (index: number) => void;
}> = ({ clip, width, height, canEdit, onHold, onDelete }) => {
  const from = clip.from ?? 0;
  const points = clip.points ?? [];
  const x = (at: number) => ((at - from) / clip.length) * width;
  const y = (level: number) => LINE_PAD + (1 - level) * (height - 2 * LINE_PAD);
  const inside = points.map((point, index) => ({ ...point, index })).filter(({ at }) => at >= from - 1e-6 && at <= from + clip.length + 1e-6);
  const line = [{ at: from, level: KotOR.volumeAt(points, from) }, ...inside, { at: from + clip.length, level: KotOR.volumeAt(points, from + clip.length) }]
    .map(({ at, level }) => `${x(at).toFixed(1)},${y(level).toFixed(1)}`).join(' ');
  return (
    <>
      <svg className="mtl-volume" width={width} height={height}>
        <polyline points={line} />
        {canEdit && <polyline className="mtl-volume-grab" points={line} onPointerDown={(e) => onHold(e, null)}><title>Drag to add a volume point</title></polyline>}
      </svg>
      {canEdit && inside.map(({ at, level, index }) => (
        <span key={index} className="mtl-volume-point" style={{ left: x(at), top: y(level) }} title={`${Math.round(level * 100)}% at ${(clip.t + at - from).toFixed(2)} s. Drag to move it, double-click to delete it`}
          onPointerDown={(e) => onHold(e, index)} onDoubleClick={(e) => { e.stopPropagation(); onDelete(index); }} />
      ))}
    </>
  );
};
