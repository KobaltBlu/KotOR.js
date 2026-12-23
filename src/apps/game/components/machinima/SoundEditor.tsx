import React, { useEffect, useMemo, useRef, useState } from "react";
import * as KotOR from "@apps/game/KotOR";
import type { GameSound, GameSoundClip, MachinimaSequence, SoundClip, SoundKind } from "@apps/game/KotOR";
import { CommitNumber, IconButton, Section, Segmented, Slider, Switch, TextField } from "./controls";
import { IconPlay, IconStop } from "./icons";

/** The settings of the clips on a sound track, with a list to pick a sound of the game from, and a sound's shape for the timeline. */

/** Draw again when a sound has loaded, or starts or stops being listened to. */
export function useSounds(): void {
  const [, redraw] = useState(0);
  useEffect(() => KotOR.onSounds(() => redraw((n) => n + 1)), []);
}

const time = (seconds: number) => {
  const tenths = Math.round(seconds * 10);
  return `${Math.floor(tenths / 600)}:${((tenths % 600) / 10).toFixed(1).padStart(4, '0')}`;
};

const KINDS: Array<{ id: SoundKind; label: string }> = [
  { id: 'music', label: 'Music' }, { id: 'effects', label: 'Effects' }, { id: 'voices', label: 'Voices' },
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

/** Find a sound of the game, listen to it and pick it. */
const SoundPicker: React.FC<{ sounds: GameSound[] | null; value: string; onPick: (sound: string) => void }> = ({ sounds, value, onPick }) => {
  const [kind, setKind] = useState<SoundKind>(() => sounds?.find((s) => s.name === value.toLowerCase())?.kind ?? lastKind);
  const [query, setQuery] = useState('');
  const found = useMemo(() => KotOR.findSounds(sounds ?? [], kind, query), [sounds, kind, query]);
  // Only some games say in their talk table which line a file is.
  const worded = useMemo(() => !!sounds && sounds.filter((s) => s.kind === 'voices' && s.about).length > 100, [sounds]);
  return (
    <>
      <Segmented size="sm" label="Kind of sound" value={kind} options={KINDS} onChange={(k) => { lastKind = k; setKind(k); }} />
      <TextField label="Find" value={query} onChange={setQuery} placeholder={kind !== 'voices' ? 'a name or a place' : worded ? 'a name, or words that are said' : 'part of a name, such as atton'} />
      {!sounds ? <p className="mnote">Listing the game&rsquo;s sounds&hellip;</p> : found.length ? (
        <ul className="msound-list" aria-label="Sounds">
          {found.slice(0, LISTED).map(({ name, about }) => (
            <li key={name} className={name === value.toLowerCase() ? 'is-on' : ''}>
              <Listen sound={name} />
              <button type="button" className="msound-pick" title={about ? `${name}: ${about}` : name} onClick={() => onPick(name)}><span>{name}</span>{about && <em>{about}</em>}</button>
            </li>
          ))}
        </ul>
      ) : <p className="mnote">No {kind === 'music' ? 'music' : kind === 'voices' ? 'voice line' : 'effect'} matches that.</p>}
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
}> = ({ clip, sequence, edit, set, onError }) => {
  useSounds();
  const [sounds, setSounds] = useState<GameSound[] | null>(null);
  const [picking, setPicking] = useState(!clip.sound);
  const [loading, setLoading] = useState('');
  const wanted = useRef('');
  useEffect(() => {
    let here = true;
    KotOR.gameSounds().then((all) => { if (here) setSounds(all); }, onError);
    return () => { here = false; wanted.current = ''; KotOR.stopListening(); };
  }, []);

  const shape = KotOR.soundShape(clip.sound);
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
      x.sound = sound;
      delete x.from;
    }, 'sound');
    setPicking(false);
  };

  return (
    <Section title="Sound">
      {clip.sound && (
        <div className="msound">
          <Listen sound={clip.sound} from={from} volume={volume} seconds={clip.length} loop={clip.loop} />
          <div>
            <strong title={clip.sound}>{clip.sound}</strong>
            <span className="msound-about">{shape ? `${time(shape.duration)}${about ? ` \u00b7 ${about}` : ''}` : shape === null ? 'This game has no such sound' : 'Loading\u2026'}</span>
          </div>
          <button type="button" className="mbtn mbtn-ghost mbtn-sm" aria-expanded={picking} onClick={() => setPicking(!picking)}>{picking ? 'Close' : 'Change'}</button>
        </div>
      )}
      {picking && <SoundPicker key={sounds ? 'ready' : 'listing'} sounds={sounds} value={clip.sound} onPick={(sound) => { void choose(sound); }} />}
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
        </>
      )}
    </Section>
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

/** How loud the part of a sound that a clip plays is, drawn over its whole width. */
export const Waveform: React.FC<{ clip: SoundClip; width: number }> = ({ clip, width }) => {
  const shape = clip.sound ? KotOR.soundShape(clip.sound) : null;
  const { from = 0, length, loop, volume = 1 } = clip;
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
      const h = Math.max(0.02, Math.min(1, peak * volume));
      d += `M${i} ${(1 - h).toFixed(3)}h1v${(2 * h).toFixed(3)}h-1z`;
    }
    return d;
  }, [shape, from, length, loop, volume, columns]);
  return path ? <svg className="mtl-wave" viewBox={`0 0 ${columns} 2`} preserveAspectRatio="none" aria-hidden="true"><path d={path} fill="currentColor" /></svg> : null;
};
