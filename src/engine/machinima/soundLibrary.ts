import { AudioEngine } from "@engine/audio/AudioEngine";
import { AudioLoader } from "@engine/audio/AudioLoader";
import { GameState } from "@engine/runtime/GameState";
import { ResourceLoader } from "@engine/loaders";
import { GameFolderLoader } from "@core/loaders/GameFolderLoader";
import { KEYManager } from "@core/managers/KEYManager";
import { TLKManager } from "@core/managers/TLKManager";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import type { MachinimaSequence, SoundClip } from "@engine/machinima/MachinimaSequence";
import { soundNames } from "@engine/machinima/sounds";
import { forgetOwnSound, isOwnSound, keepOwnSound, ownSoundNames, readOwnSound } from "@engine/machinima/ownSounds";

/**
 * The game's sounds, and the user's own files, for a sequence's sound tracks:
 * what there is to pick from, loading them, their length and shape for the timeline, and listening to one.
 *
 * @file soundLibrary.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export type SoundKind = 'music' | 'effects' | 'voices' | 'own';

export interface GameSound {
  name: string;
  kind: SoundKind;
  /** What is said, or what the game calls the track. */
  about?: string;
}

/** A sound's length in seconds, and how loud it is along the way (0 to 1, PEAKS_PER_SECOND of them each second). */
export interface SoundShape { duration: number; peaks: Float32Array }

export const PEAKS_PER_SECOND = 50;

interface Loading { buffer: AudioBuffer | null; done: boolean; ready: Promise<AudioBuffer | null> }

/** Decoded sounds are big, so once there is this much of them (in seconds) the longest unused go. */
const KEPT_SECONDS = 600;

const loaded = new Map<string, Loading>();
const shapes = new Map<string, SoundShape | null>();
const listeners = new Set<() => void>();
const key = (name: string) => name.trim().toLowerCase();
const changed = () => { for (const listener of [...listeners]) listener(); };

/** Hear when a sound has loaded, or when one starts or stops being listened to. */
export function onSounds(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// --- loading ---------------------------------------------------------------------

async function read(name: string): Promise<Uint8Array | undefined> {
  if (isOwnSound(name)) return readOwnSound(name);
  if (!ResourceLoader.getResource(ResourceTypes['wav'], name) && KEYManager.Key.getFileKey(name, ResourceTypes['wav'])) return AudioLoader.LoadSound(name);
  try { return await AudioLoader.LoadStreamWave(name); } catch { return AudioLoader.LoadSound(name); }
}

/** The loudest sample of each stretch of a sound. */
export function soundPeaks(buffer: Pick<AudioBuffer, 'numberOfChannels' | 'length' | 'sampleRate' | 'getChannelData'>): Float32Array {
  const peaks = new Float32Array(Math.max(1, Math.ceil((buffer.length / buffer.sampleRate) * PEAKS_PER_SECOND)));
  const step = buffer.sampleRate / PEAKS_PER_SECOND;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < peaks.length; i++) {
      const end = Math.min(data.length, Math.floor((i + 1) * step));
      let peak = peaks[i];
      for (let s = Math.floor(i * step); s < end; s++) { const v = Math.abs(data[s]); if (v > peak) peak = v; }
      peaks[i] = Math.min(1, peak);
    }
  }
  return peaks;
}

/** Let go of the sounds unused the longest, but none of `keep`. */
function trim(keep: ReadonlySet<string>): void {
  let seconds = 0;
  for (const { buffer } of loaded.values()) seconds += buffer?.duration ?? 0;
  for (const [name, { buffer }] of [...loaded]) {
    if (seconds <= KEPT_SECONDS) return;
    if (!buffer || keep.has(name)) continue;
    loaded.delete(name);
    seconds -= buffer.duration;
  }
}

function load(sound: string): Loading {
  const name = key(sound);
  let entry = loaded.get(name);
  if (entry) {
    // Used last goes last.
    loaded.delete(name);
  } else {
    const loading: Loading = { buffer: null, done: false, ready: Promise.resolve(null) };
    loading.ready = read(name).then(async (bytes) => {
      if (!bytes?.length) throw new Error('there is no such sound');
      // Decoding takes the bytes away, so it gets its own.
      return AudioEngine.GetAudioEngine().audioCtx.decodeAudioData(bytes.slice().buffer as ArrayBuffer);
    }).then((buffer) => {
      loading.buffer = buffer;
      if (!shapes.get(name)) shapes.set(name, { duration: buffer.duration, peaks: soundPeaks(buffer) });
    }, (error) => {
      shapes.set(name, null);
      console.warn(`Machinima: could not load the sound "${sound}"`, error);
    }).then(() => { loading.done = true; changed(); return loading.buffer; });
    entry = loading;
  }
  loaded.set(name, entry);
  return entry;
}

/** The sound itself, once it is loaded. */
export function soundBuffer(sound: string): AudioBuffer | null {
  return loaded.get(key(sound))?.buffer ?? null;
}

/** Load a sound; resolves with it, or null when there is none by that name. */
export function loadSound(sound: string): Promise<AudioBuffer | null> {
  return load(sound).ready;
}

/** A sound's length and shape: undefined while it loads, null when there is none by that name. */
export function soundShape(sound: string): SoundShape | null | undefined {
  const shape = shapes.get(key(sound));
  if (shape === undefined && sound.trim()) load(sound);
  return shape;
}

/** Load what a sequence plays, or null when it is all there, so a take has it from its first frame. */
export function loadSounds(sequence: Pick<MachinimaSequence, 'tracks'>): Promise<void> | null {
  const names = soundNames(sequence);
  trim(new Set(names.map(key)));
  const waiting = names.map(load).filter((entry) => !entry.done).map((entry) => entry.ready);
  return waiting.length ? Promise.all(waiting).then((): void => { /* loaded */ }) : null;
}

// --- the user's own files --------------------------------------------------------

/** Keep a sound file for clips to play. Returns its name. One of the same name takes its place. */
export async function addSound(file: File): Promise<string> {
  const name = file.name.trim();
  if (!isOwnSound(name)) throw new Error(`${name} is not a sound file the studio takes. Use MP3, WAV, OGG, M4A or FLAC`);
  let buffer: AudioBuffer;
  try { buffer = await AudioEngine.GetAudioEngine().audioCtx.decodeAudioData(await file.arrayBuffer()); } catch {
    throw new Error(`${name} could not be used. This browser cannot play what is in it`);
  }
  await keepOwnSound(name, file);
  loaded.set(key(name), { buffer, done: true, ready: Promise.resolve(buffer) });
  shapes.set(key(name), { duration: buffer.duration, peaks: soundPeaks(buffer) });
  changed();
  return name;
}

/** Forget a sound file. Clips that play it are silent until it is added again. */
export async function removeSound(name: string): Promise<void> {
  await forgetOwnSound(name);
  loaded.delete(key(name));
  shapes.delete(key(name));
  if (listeningTo() === key(name)) stopListening();
  changed();
}

/** Every sound file added to this browser. */
export async function ownSounds(): Promise<GameSound[]> {
  return (await ownSoundNames()).map((name) => ({ name, kind: 'own' }));
}

/** Does somebody speak in a sound clip: a voice line of the game, or a file marked as one. */
export function isVoiceClip(clip: Pick<SoundClip, 'sound' | 'voice'>): boolean {
  if (clip.voice) return true;
  const name = key(clip.sound);
  const file = (ResourceLoader.Resources[ResourceTypes['wav']] as Record<string, { file?: string }> | undefined)?.[name]?.file;
  return !!file && !isOwnSound(name) && soundKind(name, file) === 'voices';
}

// --- picking ---------------------------------------------------------------------

let catalog: Promise<GameSound[]> | null = null;

/** Which list a sound file belongs in. Beds of ambience sit among the music. */
export function soundKind(name: string, file = ''): SoundKind {
  const folder = file.toLowerCase().split(/[\\/]/)[0];
  if (folder === 'streamwaves' || folder === 'streamvoice') return 'voices';
  return folder === 'streammusic' && !/^(al|bed)_/.test(name) ? 'music' : 'effects';
}

/** What the game's tables call its music and ambience. */
function trackTitles(): Map<string, string> {
  const titles = new Map<string, string>();
  for (const table of ['ambientmusic', 'ambientsound']) {
    const rows = GameState.TwoDAManager?.datatables?.get(table)?.rows ?? {};
    for (const row of Object.values(rows) as Array<{ resource?: string; description?: string }>) {
      const name = String(row.resource ?? '').toLowerCase();
      const about = /^\d+$/.test(String(row.description)) ? TLKManager.GetStringById(Number(row.description))?.Value?.trim() : '';
      if (name && name !== '****' && about && !titles.has(name)) titles.set(name, about);
    }
  }
  return titles;
}

/** What each voice line says, from the talk table. */
function spokenLines(): Map<string, string> {
  const lines = new Map<string, string>();
  const strings = TLKManager.TLKStrings;
  for (let i = 0; i < strings.length; i++) {
    const name = strings[i]?.SoundResRef?.toLowerCase();
    if (name && !lines.has(name)) lines.set(name, (strings[i].Value ?? '').replace(/^SHOULD NOT BE TRANSLATED\s*-\s*/i, '').replace(/\s+/g, ' ').trim());
  }
  return lines;
}

/** Every sound of the game, by name. */
export function gameSounds(): Promise<GameSound[]> {
  catalog ??= (async () => {
    await GameFolderLoader.whenStreamAudioIndexed();
    const wav = ResourceTypes['wav'];
    const files = (ResourceLoader.Resources[wav] ?? {}) as Record<string, { file?: string }>;
    const about = new Map([...spokenLines(), ...trackTitles()]);
    const kinds = new Map<string, SoundKind>();
    for (const { resRef } of KEYManager.Key.getKeysByResType(wav)) kinds.set(resRef.toLowerCase(), 'effects');
    for (const [name, { file }] of Object.entries(files)) kinds.set(name, soundKind(name, file));
    return [...kinds].map(([name, kind]) => ({ name, kind, ...(about.get(name) ? { about: about.get(name) } : {}) }))
      .sort((a, b) => (a.name < b.name ? -1 : 1));
  })();
  catalog.catch(() => { catalog = null; });
  return catalog;
}

/** The sounds of a kind whose name or words have every word of `query`. */
export function findSounds(sounds: readonly GameSound[], kind: SoundKind, query = ''): GameSound[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return sounds.filter((sound) => {
    if (sound.kind !== kind) return false;
    if (!words.length) return true;
    const text = `${sound.name} ${sound.about ?? ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

// --- listening -------------------------------------------------------------------

let heard: { name: string; source: AudioBufferSourceNode | null; gain: GainNode | null } | null = null;

/** The sound being listened to in the studio, or null. */
export function listeningTo(): string | null {
  return heard?.name ?? null;
}

export function stopListening(): void {
  const was = heard;
  if (!was) return;
  heard = null;
  if (was.source) was.source.onended = null;
  try { was.source?.stop(); } catch { /* already over */ }
  was.source?.disconnect();
  was.gain?.disconnect();
  changed();
}

/** Play a sound now, outside of any take, in place of one already playing. Resolves with whether there is one. */
export async function listenTo(sound: string, { from = 0, volume = 1, seconds, loop = false }: { from?: number; volume?: number; seconds?: number; loop?: boolean } = {}): Promise<boolean> {
  stopListening();
  const mine: NonNullable<typeof heard> = { name: key(sound), source: null, gain: null };
  heard = mine;
  changed();
  const buffer = await loadSound(sound);
  if (heard !== mine) return !!buffer;
  if (!buffer) { stopListening(); return false; }
  const ctx = AudioEngine.GetAudioEngine().audioCtx;
  if (ctx.state === 'suspended') void ctx.resume();
  mine.gain = ctx.createGain();
  mine.gain.gain.value = volume;
  mine.gain.connect(AudioEngine.addedChannel.getGainNode());
  mine.source = ctx.createBufferSource();
  mine.source.buffer = buffer;
  mine.source.loop = loop;
  mine.source.connect(mine.gain);
  mine.source.onended = () => { if (heard === mine) stopListening(); };
  mine.source.start(0, loop ? from % buffer.duration : from);
  if (seconds !== undefined) mine.source.stop(ctx.currentTime + seconds);
  trim(new Set([mine.name]));
  return true;
}
