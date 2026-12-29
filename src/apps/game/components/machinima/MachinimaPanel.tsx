import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as KotOR from "@apps/game/KotOR";
import type {
  CameraKey, CameraShot, CaptureMode, Clip, Clipboard, ClipType, DirectorCameraMode, DirectorStatus, EaseName, GraphicsName, MachinimaPreset, MachinimaSequence,
  MachinimaTake, PlacedCamera, Removed, SequenceItems, SequenceTrack, ShotRange, ShotTransition, TagAim, TitleStyle, TrackKind,
} from "@apps/game/KotOR";
import { Timeline, shotTitle, timecode, trackTitle, type MenuTarget } from "./Timeline";
import { NOTHING, itemCount, onlyOne, pick, pickTrack, pickTransition, stillThere, type Selection } from "./selection";
import { Menu, type MenuEntry, type OpenMenu } from "./Menu";
import { PathGlyph } from "./PathGlyph";
import { PathMap } from "./PathMap";
import { CommitInput, CommitNumber, IconButton, NumberField, Section, Segmented, Switch, TextField } from "./controls";
import { FilterEditor, type FilterCompare } from "./FilterEditor";
import { CompareView } from "./CompareView";
import { FocusEditor } from "./FocusEditor";
import { TRANSITIONS, TransitionEditor, changeTransition, transitionId } from "./TransitionEditor";
import { EchoFields } from "./SoundEditor";
import { ClipEditor, FocusChoice, OptionalNumber, TAG_LIST_ID, TagList, TrackEditor } from "./ClipEditor";
import {
  IconCamera, IconClose, IconCode, IconCopy, IconDownload, IconEye, IconFilm, IconGear, IconKeyframe, IconLibrary, IconMap, IconExpand, IconFade,
  IconNextKey, IconPin, IconPlay, IconPlus, IconPrevKey, IconRecord, IconRedo, IconRename, IconSave, IconSliders,
  IconStop, IconTarget, IconToEnd, IconToStart, IconTrash, IconTravel, IconUndo, IconUpload,
} from "./icons";
import "./pictureAssets";
import "./machinima.scss";

/** How high a spot is over the floor below it, or nothing where there is no floor. */
function aboveFloor([x, y, z]: readonly [number, number, number]): string {
  const floor = KotOR.Machinima.floorUnder(x, y, z);
  return floor === undefined ? '' : `${(z - floor).toFixed(2)} m above the floor`;
}

/**
 * Machinima studio: a library of presets, saved sequences and takes (left), an
 * inspector for whatever is selected, or the sequence when nothing is (right),
 * and a transport bar with the timeline (bottom), around the game view. New
 * shots, keys, clips and tracks come from the Add menu or a right click on the
 * timeline; how takes are captured is set beside Record.
 *
 * A developer tool, so plain HTML rather than game GUI; none of it is in a
 * built-in recording, which reads the game canvas only.
 *
 * Ctrl+Shift+M shows / hides it (or open the game with ?machinima=1).
 * While it is open: F9 records, Shift+F9 previews, Esc stops (or, with
 * nothing running, takes the camera back from the fly camera). N adds a shot
 * and K a key, Delete removes what is selected, Ctrl+D duplicates the selected
 * shots or clips, Ctrl+K splits the selected clip or the shot at the playhead, [ and ] step between
 * keys, and Ctrl+Z / Ctrl+Y undo and redo edits (outside text fields).
 */

const Director = () => KotOR.Machinima;

const EASES: Array<{ id: NonNullable<CameraKey['ease']>; label: string; hint: string }> = [
  { id: 'linear', label: 'Linear', hint: 'Constant speed' },
  { id: 'in', label: 'In', hint: 'Starts slow' },
  { id: 'out', label: 'Out', hint: 'Ends slow' },
  { id: 'inOut', label: 'In-out', hint: 'Slow at both ends' },
  { id: 'smooth', label: 'Smooth', hint: 'Smootherstep' },
  { id: 'hold', label: 'Hold', hint: 'Stays on this key until the next (a cut)' },
];

const GRAPHICS: Array<{ id: GraphicsName; label: string }> = [
  { id: 'waterReflections', label: 'Water reflections' },
  { id: 'enhancedWater', label: 'Enhanced water' },
  { id: 'waterRefraction', label: 'Water refraction' },
  { id: 'waterRipples', label: 'Water ripples' },
  { id: 'waterFoam', label: 'Shoreline foam' },
  { id: 'screenSpaceReflections', label: 'Screen-space reflections' },
  { id: 'roomReflections', label: 'Reflection probes' },
  { id: 'glassReflections', label: 'Glass reflections' },
  { id: 'ambientOcclusion', label: 'Ambient occlusion' },
  { id: 'contactShadows', label: 'Contact shadows' },
  { id: 'volumetricFog', label: 'Volumetric fog' },
  { id: 'bloom', label: 'Bloom' },
  { id: 'lensFlares', label: 'Lens flares' },
  { id: 'temporalAA', label: 'Temporal AA' },
  { id: 'grass', label: 'Grass' },
  { id: 'toneMapping', label: 'Tone mapping' },
  { id: 'filmGrain', label: 'Film grain' },
  { id: 'filmGlow', label: 'Film glow' },
  { id: 'chromaticAberration', label: 'Chromatic aberration' },
];

const PREFS_KEY = 'machinima.studio';
type LibraryTab = 'presets' | 'saved' | 'takes';
/** Where the camera goes after a shot or key is added: keep flying, or back to the character. */
type AfterKey = 'fly' | 'player';
interface StudioPrefs {
  library: boolean; inspector: boolean; libraryTab: LibraryTab;
  afterKey: AfterKey;
  /** The fly controls card is open (it stays as left between sessions). */
  flyHelp: boolean;
  /** The fly camera's base speed, kept between sessions (null: the game's default). */
  flySpeed: number | null;
  /** The top-down map of the camera path is shown, and at its large size. */
  map: boolean;
  mapLarge: boolean;
  /** Height of the dock in pixels (the timeline gets what the transport bar leaves). */
  dock: number;
  /** Show the sequence's filter in the game view while editing, not only in previews and takes. */
  showFilter: boolean;
  showFocus: boolean;
  /** Drags on the timeline snap to what is near. */
  snapping: boolean;
  /** New sequences start with the watermark. */
  watermarkNew: boolean;
  /** Lines to keep titles inside of, while the camera is held. */
  safeMargins: boolean;
}
const DEFAULT_PREFS: StudioPrefs = {
  library: true, inspector: true, libraryTab: 'presets', afterKey: 'fly', flyHelp: true, flySpeed: null, map: true, mapLarge: false, dock: 300, showFilter: true, showFocus: true, snapping: true, watermarkNew: false, safeMargins: false,
};

const DOCK_MIN = 210;
/** The dock leaves at least this much of the window to the panes above it. */
const clampDock = (h: number) => Math.round(Math.max(DOCK_MIN, Math.min(window.innerHeight - 260, h)));

const CAMERA_MODES: Array<{ id: DirectorCameraMode; label: string; hint: string }> = [
  { id: 'player', label: 'Player', hint: 'The game\'s own camera, following your character (Esc from the fly camera)' },
  { id: 'fly', label: 'Fly', hint: 'Fly the camera freely to frame a shot (F8)' },
  { id: 'sequence', label: 'Sequence', hint: 'Hold the camera on the sequence at the playhead' },
];

const FLY_CONTROLS: Array<{ keys: string[]; action: string }> = [
  { keys: ['W', 'A', 'S', 'D'], action: 'Move' },
  { keys: ['E', 'Q'], action: 'Up / down' },
  { keys: ['Right mouse'], action: 'Hold and drag to look' },
  { keys: ['\u2190', '\u2191', '\u2192', '\u2193'], action: 'Pan and tilt' },
  { keys: ['Shift'], action: 'Fast' },
  { keys: ['Alt'], action: 'Slow' },
  { keys: ['Wheel'], action: 'Flying speed' },
  { keys: ['N'], action: 'New shot from here' },
  { keys: ['K'], action: 'Add a key here' },
  { keys: ['Esc'], action: 'Back to player camera' },
];

function loadPrefs(): StudioPrefs {
  try { return { ...DEFAULT_PREFS, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; } catch { return DEFAULT_PREFS; }
}

function openOnLoad(): boolean {
  try { return new URLSearchParams(window.location.search).get('machinima') === '1'; } catch { return false; }
}

function megabytes(bytes: number): string {
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

/** Focus is somewhere typing goes (a text field), so studio shortcuts stay out of the way. */
function typingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el?.tagName) return false;
  if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
  if (el.tagName !== 'INPUT') return false;
  const type = (el as HTMLInputElement).type;
  return type !== 'range' && type !== 'checkbox' && type !== 'radio' && type !== 'button';
}

/** Keys typed in the studio must not reach the game's controls. */
const stopKeys = (e: React.KeyboardEvent) => e.stopPropagation();

type Toast = { id: number; text: string; kind: 'info' | 'success' | 'error' };

/** Output sizes offered for takes; any other size shows as Custom. */
const RESOLUTIONS: Array<{ id: string; label: string; size: [number, number] | null; hint: string }> = [
  { id: 'window', label: 'Window', size: null, hint: 'Render at the size of the game window' },
  { id: '720p', label: '720p', size: [1280, 720], hint: '1280 × 720' },
  { id: '1080p', label: '1080p', size: [1920, 1080], hint: '1920 × 1080' },
  { id: '1440p', label: '1440p', size: [2560, 1440], hint: '2560 × 1440' },
  { id: '4k', label: '4K', size: [3840, 2160], hint: '3840 × 2160' },
  { id: 'custom', label: 'Custom', size: null, hint: 'Pick a width and height' },
];
/** Largest output side (the sequence validator's limit). */
const MAX_SIDE = 8192;
const clampSide = (v: number) => Math.max(16, Math.min(MAX_SIDE, Math.round(v)));

const resolutionId = (size: [number, number] | null | undefined): string => {
  if (!size) return 'window';
  return RESOLUTIONS.find((r) => r.size && r.size[0] === size[0] && r.size[1] === size[1])?.id ?? 'custom';
};

// --- the studio ---------------------------------------------------------------

export const MachinimaPanel: React.FC = () => {
  const [open, setOpen] = useState<boolean>(openOnLoad);
  const [status, setStatus] = useState<DirectorStatus>(() => Director().status());
  const [tick, setTick] = useState(0);
  const [prefs, setPrefs] = useState<StudioPrefs>(loadPrefs);
  const [saved, setSaved] = useState<string[]>([]);
  const [mode, setMode] = useState<CaptureMode>('builtin');
  const [audio, setAudio] = useState(true);
  const [json, setJson] = useState<{ text: string; error: string | null } | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [chosen, setSelection] = useState<Selection>(NOTHING);
  const [travelling, setTravelling] = useState<string | null>(null);
  /** The time while the camera moves, read every frame; null when nothing plays. */
  const [playT, setPlayT] = useState<number | null>(null);
  const [flySpeed, setFlySpeed] = useState(() => Director().flySpeed);
  /** The transport bar's sequence name is being edited. */
  const [namingSequence, setNamingSequence] = useState(false);
  /** The saved sequence being renamed in the library. */
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The capture settings beside Record are open. */
  const [capturing, setCapturing] = useState(false);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const menuId = useRef(0);
  /** The track or shot to be named in the inspector, by id. */
  const [naming, setNaming] = useState<string | null>(null);
  const toastId = useRef(0);
  /** What was cut or copied last; it stays when another sequence is opened. */
  const [board, setBoard] = useState<Clipboard | null>(null);

  const sequence: MachinimaSequence | null = Director().sequence;
  const refresh = useCallback(() => setTick((n) => n + 1), []);

  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastId.current;
    setToasts((list) => [...list.slice(-3), { id, text, kind }]);
    if (kind !== 'error') setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 4500);
  }, []);
  const report = useCallback((error: unknown) => toast(String((error as Error)?.message ?? error), 'error'), [toast]);
  const copyFfmpegCommand = useCallback((take: MachinimaTake) => {
    const command = KotOR.takeFfmpegCommand(take);
    if (!command) return;
    navigator.clipboard.writeText(command).then(
      () => toast('ffmpeg command copied: run it in the folder you saved the take to', 'success'),
      () => toast(`Could not copy; the command is: ${command}`, 'error'),
    );
  }, [toast]);

  const setPref = <K extends keyof StudioPrefs>(key: K, value: StudioPrefs[K]) => {
    setPrefs((p) => {
      const next = { ...p, [key]: value };
      try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* private mode */ }
      return next;
    });
  };

  const reloadSaved = useCallback(() => { Director().list().then(setSaved).catch(report); }, [report]);

  useEffect(() => Director().onChange((s) => setStatus(s)), []);
  // F8, a dialog or a load can change the camera without the director: check a few times a second.
  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => {
      const mode = Director().cameraMode;
      setStatus((s) => (s.cameraMode === mode ? s : { ...s, cameraMode: mode }));
      // The wheel changes the fly speed inside the game; show it and keep it for next time.
      const speed = Director().flySpeed;
      setFlySpeed((old) => {
        if (old !== speed) setPref('flySpeed', speed);
        return speed;
      });
    }, 250);
    return () => window.clearInterval(id);
  }, [open]);
  // The fly speed from last time, once per session.
  const speedRestored = useRef(false);
  useEffect(() => {
    if (!open || speedRestored.current) return;
    speedRestored.current = true;
    if (prefs.flySpeed != null) { Director().flySpeed = prefs.flySpeed; setFlySpeed(Director().flySpeed); }
  }, [open, prefs.flySpeed]);
  // The studio needs the browser's cursor: while it is open the game only
  // locks the mouse for camera drags (so the fly camera never hits an edge).
  useEffect(() => {
    KotOR.Mouse.holdPointerLock('machinima', open);
    return () => KotOR.Mouse.holdPointerLock('machinima', false);
  }, [open]);
  useEffect(() => { if (open) reloadSaved(); }, [open, reloadSaved, status.storeRevision]);
  useEffect(() => { if (status.lastError) toast(status.lastError, 'error'); }, [status.lastError, toast]);

  const state = status.state;
  const taking = state === 'countdown' || state === 'playing';
  const previewing = state === 'preview';
  const busy = taking || previewing;
  const duration = status.duration;
  const stateLabel = state === 'scrub' ? 'Holding sequence'
    : state !== 'idle' ? state
    : status.cameraMode === 'fly' ? 'Fly camera' : 'Player camera';

  // The director reports ten times a second; follow it every frame while the camera moves.
  useEffect(() => {
    if (!busy) return;
    let raf = 0;
    const tick = () => { setPlayT(Director().t); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); setPlayT(null); };
  }, [busy]);
  // Worked out, not copied into state: a copy would render the studio twice for every step of a scrub.
  const liveT = (busy ? playT : null) ?? status.t;

  // The sequence is edited in place, so these are worked out on every render.
  const camera = KotOR.cameraTrack(sequence);
  const shots = KotOR.shotRanges(sequence);
  const shownKeys = KotOR.shownKeys(sequence);
  const keyNumber = (id: string) => KotOR.shownKeys(Director().sequence).findIndex(({ key }) => key.id === id) + 1;
  /** The part that previews and takes play, or null for all of it. */
  const range = KotOR.sequenceRange(sequence);
  // What was picked and is gone (deleted, undone, or in another sequence) is not picked.
  const selection = stillThere(chosen, (kind, id) => (kind === 'shots' ? shots.some((r) => r.id === id)
    : kind === 'keys' ? shownKeys.some(({ key }) => key.id === id)
    : kind === 'transition' ? shots.some((r) => r.id === id && !!KotOR.transitionInto(r))
    : !!(kind === 'clips' ? KotOR.findClip(sequence, id) : KotOR.findTrack(sequence, id))));
  const pickedTrack = KotOR.findTrack(sequence, selection.track);

  // The filter shows while the studio is open, and only in previews and takes once it is closed.
  const filterShown = open && prefs.showFilter;
  useEffect(() => { Director().liveFilter = filterShown; return () => { Director().liveFilter = false; }; }, [filterShown]);

  // Before and after, for as long as the studio is open. Asking for it shows the filter too.
  const [compare, setCompare] = useState<FilterCompare>('after');
  const comparing = filterShown && compare !== 'after' ? compare : null;
  const pickCompare = (next: FilterCompare) => { if (!prefs.showFilter) setPref('showFilter', true); setCompare(next); };
  useEffect(() => { if (!open) setCompare('after'); }, [open]);
  useEffect(() => { Director().compare = comparing; return () => { Director().compare = null; }; }, [comparing]);

  const focusShown = open && prefs.showFocus;
  useEffect(() => { Director().liveFocus = focusShown; return () => { Director().liveFocus = false; }; }, [focusShown]);

  Director().watermarkNew = prefs.watermarkNew;
  useEffect(() => { Director().safeMargins = open && prefs.safeMargins; }, [open, prefs.safeMargins]);

  // --- actions ----------------------------------------------------------------

  // A file let go beside the timeline must not open in place of the game.
  useEffect(() => {
    const stop = (e: DragEvent) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); };
    window.addEventListener('dragover', stop);
    window.addEventListener('drop', stop);
    return () => { window.removeEventListener('dragover', stop); window.removeEventListener('drop', stop); };
  }, []);

  const guard = (fn: () => void) => { try { fn(); } catch (error) { report(error); } };
  const blurUi = () => (document.activeElement as HTMLElement | null)?.blur?.();

  const playable = (s: MachinimaSequence | null): boolean => KotOR.shotRanges(s).length > 0;
  const record = useCallback(() => {
    if (!playable(Director().sequence)) { toast('Add a shot or load a preset first', 'error'); return; }
    guard(() => {
      blurUi();
      Director().play({ mode, audio }).then((take) => {
        if (take) toast(`Recorded ${take.name} · ${take.seconds.toFixed(1)} s · ${megabytes(take.blob.size)}. It is in the Library, under Takes`, 'success');
        refresh();
      }).catch(report);
    });
  }, [mode, audio, refresh, report, toast]);

  /** Preview from the playhead; from the start (or the in point) when it is not on the part that plays. */
  const preview = useCallback(() => {
    if (!playable(Director().sequence)) return;
    const at = Director().t;
    const part = KotOR.sequenceRange(Director().sequence) ?? { start: 0, end: Director().status().duration };
    const from = at >= part.start && at < part.end - 0.05 ? at : part.start;
    guard(() => { blurUi(); Director().preview({ from }).catch(report); });
  }, [report]);

  const togglePreview = useCallback(() => {
    if (Director().state === 'preview') Director().stop(); else preview();
  }, [preview]);

  /** Move the playhead, holding the camera there when the sequence places it. */
  const scrub = useCallback((t: number) => guard(() => Director().seek(t)), []);

  const jumpKey = (dir: -1 | 1) => {
    // In the order they are seen; two keys on a cut are two stops, one each side of it.
    if (!shownKeys.length) return;
    const stops = shownKeys.map(({ key }) => ({ id: key.id, t: KotOR.keyViewTime(sequence!, key.id) }));
    const at = stops.findIndex(({ id }) => id === onlyOne(selection, 'keys'));
    let to = at >= 0 && Math.abs(stops[at].t - liveT) < 1e-3 ? at + dir
      : dir > 0 ? stops.findIndex(({ t }) => t > liveT + 1e-4) : stops.filter(({ t }) => t < liveT - 1e-4).length - 1;
    if (to < 0) to = dir > 0 ? stops.length - 1 : 0;
    const stop = stops[Math.min(stops.length - 1, to)];
    setSelection(pick('keys', stop.id));
    scrub(stop.t);
  };

  /** Edits sharing a `group` (a drag, a slider, typing) undo as one step. */
  const editSequence = (mutate: (s: MachinimaSequence) => void, group?: string) => { guard(() => { Director().edit(mutate, group); refresh(); }); };

  /** A locked track takes no edits; says so. */
  const refuseLocked = (track: SequenceTrack | undefined): boolean => {
    if (!track?.locked) return false;
    toast(`${titleOf(track)} is locked. Unlock it on the timeline first`);
    return true;
  };
  /** The same for edits to shots and keys. */
  const editCamera = (mutate: (s: MachinimaSequence) => void, group?: string) => { if (!refuseLocked(camera)) editSequence(mutate, group); };

  /** The sequence as it was when a drag on the timeline began. */
  const dragFrom = useRef<{ id: number; sequence: string } | null>(null);
  /**
   * An edit from a drag, which undoes as one step however long it takes. Each
   * is made on the sequence as the drag found it, so dragging back puts back
   * what was pushed aside on the way.
   */
  const dragEdit = (mutate: (s: MachinimaSequence) => void, drag: number) => guard(() => {
    if (dragFrom.current?.id !== drag) dragFrom.current = { id: drag, sequence: JSON.stringify(Director().sequence) };
    const from = dragFrom.current.sequence;
    Director().edit((s) => {
      for (const field of Object.keys(s) as Array<keyof MachinimaSequence>) delete s[field];
      Object.assign(s, JSON.parse(from));
      mutate(s);
    }, `drag:${drag}`, true);
    refresh();
  });

  const editShot = (id: string, mutate: (shot: CameraShot) => void, field: string) => editCamera((s) => {
    const range = KotOR.shotRanges(s).find((r) => r.id === id);
    if (range) mutate(range.shot);
  }, `shot:${id}:${field}`);

  /** Set how the shot before gives way to this one; without a transition it is a cut. */
  const setTransition = (id: string, transition: ShotTransition | undefined, field = 'type') =>
    editShot(id, (shot) => { if (transition) shot.transition = transition; else delete shot.transition; }, `transition-${field}`);

  const editKey = (id: string, patch: Partial<CameraKey>) => editCamera((s) => {
    const place = KotOR.findKey(s, id);
    if (!place) return;
    Object.assign(place.key, patch);
    for (const field of Object.keys(patch) as Array<keyof CameraKey>) if (patch[field] === undefined) delete place.key[field];
  }, `key:${id}:${Object.keys(patch).join(',')}`);

  /** Change a clip; edits to one field in a row undo as one step. */
  const editClip = (id: string, mutate: (clip: any) => void, field: string) => editSequence((s) => {
    const place = KotOR.findClip(s, id);
    if (place) mutate(place.clip);
  }, `clip:${id}:${field}`);

  const setShotLength = (id: string, seconds: number) => editCamera((s) => KotOR.setShotLength(s, id, seconds), `shot-length:${id}`);
  const trimShotStart = (range: ShotRange, by: number) => { editCamera((s) => KotOR.trimShotStart(s, range.id, by)); scrub(range.start); };
  /** Put a shot after `to` of the others. */
  const moveShot = (id: string, to: number) => {
    editCamera((s) => KotOR.moveShots(s, [id], to));
    const now = KotOR.shotRanges(Director().sequence).find((r) => r.id === id);
    if (now) scrub(now.start);
  };

  /**
   * Who films a shot. The game's camera leaves its keys unused; back on your
   * own, one that has none gets a key of what the screen shows.
   */
  const filmShot = (range: ShotRange, by: 'own' | 'game') => editCamera((s) => {
    const shot = KotOR.shotRanges(s)[range.index].shot;
    if (by === 'game') { shot.camera = 'game'; return; }
    if (!shot.keys.length) shot.keys.push({ ...Director().viewKey(), id: KotOR.newId() });
    delete shot.camera;
  });

  /** Set the in or out point; what plays needs some length. */
  const setRange = (point: 'in' | 'out', at: number = liveT) => {
    if (!sequence || !duration) { toast('Add a shot first', 'error'); return; }
    if (point === 'in' ? at > duration - KotOR.MIN_RANGE_SECONDS : at < KotOR.MIN_RANGE_SECONDS) {
      toast(point === 'in' ? 'Nothing plays after this point. Set the in point sooner' : 'Nothing plays before this point. Set the out point later', 'error');
      return;
    }
    editSequence((s) => KotOR.setRangePoint(s, point, at));
  };
  const clearRange = () => { if (sequence?.range) editSequence((s) => { delete s.range; }); };
  const goToRange = (point: 'in' | 'out') => scrub(point === 'in' ? range?.start ?? 0 : range?.end ?? duration);

  const splitShot = (at: number = liveT) => {
    if (!KotOR.canSplitAt(shots, at)) { if (shots.length) toast('Move the playhead inside a shot to split it', 'error'); return; }
    editCamera((s) => { const second = KotOR.splitShot(s, at); if (second) setSelection(pick('shots', second.id)); });
  };

  const splitClip = (id: string, at: number) => editSequence((s) => { const second = KotOR.splitClip(s, id, at); if (second) setSelection(pick('clips', second.id)); });
  /** Ctrl+K: the picked clip when the playhead is on it, else the shot. */
  const splitPicked = () => {
    const place = KotOR.findClip(sequence, onlyOne(selection, 'clips'));
    if (!place) { splitShot(); return; }
    if (refuseLocked(place.track)) return;
    if (!KotOR.canSplitClip(place.clip, liveT)) { toast(KotOR.isSpan(place.clip) ? 'Move the playhead inside the clip to split it' : 'What an actor does cannot be split', 'error'); return; }
    splitClip(place.clip.id, liveT);
  };

  // --- tracks -----------------------------------------------------------------

  const setTrack = (id: string, patch: { muted?: boolean; locked?: boolean; follow?: boolean }) => editSequence((s) => KotOR.setTrack(KotOR.findTrack(s, id)!, patch));

  const addLayer = (kind: 'overlay' | 'effects' | 'sound') => editSequence((s) => { setSelection(pickTrack(KotOR.addLayerTrack(s, kind).id)); });

  /** A new part, to be named and given an object in the inspector. */
  const addActor = () => {
    editSequence((s) => { const track = KotOR.addActor(s, 'pc', KotOR.freeActorName(s, 'Actor')); setSelection(pickTrack(track.id)); setNaming(track.id); });
    setPref('inspector', true);
  };

  const nameTrack = (track: SequenceTrack, name: string) => {
    const problem = track.kind === 'actor' ? KotOR.actorNameProblem(sequence, name, track) : null;
    if (problem) { toast(problem, 'error'); return; }
    editSequence((s) => KotOR.nameTrack(s, KotOR.findTrack(s, track.id)!, name));
  };

  const recastActor = (id: string, to: string) => {
    if (KotOR.isActorRef(to)) { toast('Pick an object in the area, not another actor', 'error'); return; }
    editSequence((s) => { const track = KotOR.findTrack(s, id); if (track?.kind === 'actor') KotOR.recastActor(s, track, to); });
  };

  const removeTrack = (track: SequenceTrack) => {
    if (track.kind === 'camera' || refuseLocked(track)) return;
    const name = titleOf(track);
    editSequence((s) => KotOR.removeTrack(s, track.id));
    toast(`${name}${track.clips.length ? ` and its ${countOf(track.clips.length, 'clip')}` : ''} deleted (Ctrl+Z to undo)`);
  };

  // --- clips ------------------------------------------------------------------

  /** Where a new clip of a kind goes: the picked track, or the picked clip's, when it is of that kind. */
  const homeFor = (kind: TrackKind): string | undefined => {
    const place = KotOR.findClip(sequence, onlyOne(selection, 'clips'));
    // Not beside the watermark, unless its track itself is picked.
    const track = pickedTrack ?? (place && !KotOR.isWhole(place.clip) ? place.track : undefined);
    return track?.kind === kind && !track.locked ? track.id : undefined;
  };

  const addClip = (type: ClipType, t: number, on?: string) => guard(() => {
    if (refuseLocked(KotOR.findTrack(sequence, on))) return;
    setSelection(pick('clips', Director().addClip(type, t, on ?? homeFor(KotOR.CLIP_KIND[type]))));
    // It is nothing until a sound is picked for it.
    if (type === 'sound') setPref('inspector', true);
    refresh();
  });

  /** Fade to black until the end of the sequence, or in from black, from `t`. */
  const addFade = (dir: 'in' | 'out', t: number, on?: string) => guard(() => {
    if (refuseLocked(KotOR.findTrack(sequence, on))) return;
    const end = shots.length ? duration : undefined;
    setSelection(pick('clips', Director().placeClip(KotOR.fadeClip(dir, t, end !== undefined && end > t ? end : undefined), on ?? homeFor('overlay'))));
    refresh();
  });

  /** Hold the camera where an overlay has come in, to see it. */
  const showClip = (id: string) => {
    const clip = KotOR.findClip(Director().sequence, id)?.clip;
    if (clip && Director().canHold) scrub(clip.t + (KotOR.isSpan(clip) ? Math.min(KotOR.clipInSeconds(clip), clip.length / 2) : 0));
  };

  /** A ready-made title at `t`, with the cursor in its words. */
  const addTitle = (style: TitleStyle, t: number, on?: string) => guard(() => {
    if (refuseLocked(KotOR.findTrack(sequence, on))) return;
    const id = Director().addTitle(style, t, on ?? homeFor('overlay'));
    startNaming(pick('clips', id), id);
    showClip(id);
    refresh();
  });

  const watermark = KotOR.findWatermark(sequence);
  const setWatermark = (on: boolean) => {
    if (!on) { if (!refuseLocked(watermark?.track)) editSequence((s) => KotOR.removeWatermark(s)); return; }
    editSequence((s) => { KotOR.addWatermark(s); });
    if (Director().canHold) scrub(liveT);
  };
  /** Its settings in the inspector, put on first when there is none. */
  const editWatermark = () => {
    if (!watermark) setWatermark(true);
    const id = KotOR.findWatermark(Director().sequence)?.clip.id;
    if (id) { setSelection(pick('clips', id)); setPref('inspector', true); }
  };

  /** Make an overlay or effect last as long as the shot it starts in, or the whole sequence. */
  const fitClip = (id: string, to: 'shot' | 'sequence') => {
    const place = KotOR.findClip(sequence, id);
    if (!place || refuseLocked(place.track)) return;
    const over = to === 'shot' ? KotOR.shotAt(shots, place.clip.t) : { start: 0, end: duration };
    if (!shots.length || !over) { toast('Add a shot first', 'error'); return; }
    editClip(id, (clip) => { clip.t = over.start; clip.length = over.end - over.start; if (to === 'sequence') clip.whole = true; else delete clip.whole; }, `fit-${to}`);
  };

  /** Turn a sound down wherever a voice on the sound tracks plays over it. */
  const dipUnderVoices = (id: string) => guard(() => {
    if (refuseLocked(KotOR.findClip(sequence, id)?.track)) return;
    const options = { isVoice: KotOR.isVoiceClip, durationOf: (sound: string) => KotOR.soundShape(sound)?.duration };
    const probe = JSON.parse(JSON.stringify(sequence)) as MachinimaSequence;
    if (!KotOR.dipUnderVoices(probe, id, options)) { toast('No voice on the sound tracks plays over this sound', 'error'); return; }
    let times = 0;
    editSequence((s) => { times = KotOR.dipUnderVoices(s, id, options); });
    toast(`It now dips ${times === 1 ? 'once' : `${times} times`}. Drag the points to change that`);
  });

  /** Sound files dropped on the timeline: keep them, and put them there one after another. */
  const dropSounds = async (files: File[], t: number, on?: string) => {
    const track = KotOR.findTrack(sequence, on);
    const home = track?.kind === 'sound' && !track.locked ? track.id : homeFor('sound');
    const here = Director().sequence;
    let at = t;
    for (const file of files) {
      try {
        const sound = await KotOR.addSound(file);
        if (Director().sequence !== here) return;
        const seconds = Math.round((KotOR.soundShape(sound)?.duration ?? 1) * 1000) / 1000;
        const room = KotOR.filmEnd(Director().sequence!) - at;
        if (room < KotOR.MIN_CLIP_SECONDS) { toast(`${sound} was added to your sounds, but the sequence ends before it could start`); continue; }
        const length = Math.max(KotOR.MIN_CLIP_SECONDS, Math.min(seconds, room));
        setSelection(pick('clips', Director().placeClip({ type: 'sound', t: at, length, sound }, home)));
        at = Math.round((at + length) * 1000) / 1000;
        refresh();
      } catch (error) { report(error); }
    }
  };

  const moveToTrack = (id: string, trackId: string) => editSequence((s) => { KotOR.moveToTrack(s, [id], trackId); });

  const runClip = (id: string) => guard(() => {
    const place = KotOR.findClip(sequence, id);
    if (!place || place.track.kind !== 'actor') return;
    const problems = KotOR.clipProblems(place.clip, sequence);
    if (problems.length) { toast(`This clip ${problems[0]}`, 'error'); return; }
    blurUi();
    Director().runClip(place.clip, place.track);
  });

  // --- what is picked ---------------------------------------------------------

  /** Where each picked thing starts and ends (a clip with no set length counts as a second). */
  const itemTimes = (items: SequenceItems): Array<{ start: number; end: number }> => [
    ...shots.filter((r) => items.shots.includes(r.id)),
    ...shownKeys.filter(({ key }) => items.keys.includes(key.id)).map(({ t }) => ({ start: t, end: t })),
    ...items.clips.map((id) => KotOR.findClip(sequence, id)!).map(({ clip, track }) => ({ start: clip.t, end: clip.t + (Director().clipSeconds(clip, track) || 1) })),
  ];
  const itemsStart = (items: SequenceItems): number => Math.min(...itemTimes(items).map((t) => t.start));
  const itemsEnd = (items: SequenceItems): number => Math.max(...itemTimes(items).map((t) => t.end));
  const markItems = (items: SequenceItems) => editSequence((s) => {
    KotOR.setRangePoint(s, 'in', itemsStart(items));
    KotOR.setRangePoint(s, 'out', Math.min(duration, itemsEnd(items)));
  });

  /** What can be changed of the picked things; says so when that is nothing. */
  const changeable = (items: SequenceItems): SequenceItems | null => {
    const free: SequenceItems = {
      shots: camera?.locked ? [] : items.shots, keys: camera?.locked ? [] : items.keys,
      clips: items.clips.filter((id) => !KotOR.findClip(sequence, id)?.track.locked),
    };
    if (itemCount(free)) return free;
    if (itemCount(items)) toast('That is on a locked track. Unlock it on the timeline first');
    return null;
  };

  const removeItems = (picked: SequenceItems = selection, cut = false) => {
    const items = changeable(picked);
    if (!items) return;
    // A shot is told by its name, when it is the only thing.
    const shot = itemCount(items) === 1 ? shots.find((r) => r.id === items.shots[0]) : undefined;
    let gone: Removed = { shots: 0, keys: 0, clips: 0, kept: 0 };
    editSequence((s) => {
      if (!cut) { gone = KotOR.removeItems(s, items); return; }
      const done = KotOR.cutItems(s, items);
      gone = done.gone;
      setBoard(done.board);
    });
    const kept = itemCount(picked) - itemCount(items);
    const what = shot ? `${shotTitle(shot)}${gone.clips ? ` and ${countOf(gone.clips, 'clip')} during it` : ''}` : describe(gone);
    const lastKey = !items.shots.length && gone.shots ? '. A shot with no keys left goes too' : '';
    if (gone.shots + gone.keys + gone.clips) toast(`${what} ${cut ? 'cut' : 'deleted'} (Ctrl+Z to undo)${lastKey}${kept ? `. ${kept} on locked tracks left as they are` : ''}`);
  };

  const copyPicked = (items: SequenceItems = selection) => {
    if (!sequence || !itemCount(items)) return;
    setBoard(KotOR.copyItems(sequence, items));
    toast(`${describe(tally(items))} copied`);
  };
  const cutPicked = (items: SequenceItems = selection) => { if (itemCount(items)) removeItems(items, true); };

  /** Paste shots after shot `after`, or keys and clips at `at`, on track `onto` when that takes them. */
  const pasteItems = (from: Clipboard, at: number, after?: number, onto?: string) => {
    if (!sequence) { toast('Open a sequence or start a new one first', 'error'); return; }
    if ((from.shots.length || from.keys.length) && refuseLocked(camera)) return;
    let left = 0;
    let items = KotOR.noItems();
    editSequence((s) => { ({ items, left } = KotOR.pasteItems(s, from, at, after, onto)); });
    setSelection(items);
    const first = KotOR.shotRanges(Director().sequence).find((r) => r.id === items.shots[0]);
    if (first) scrub(first.start);
    if (left) toast(`${left} not pasted: keys have to fit in one of your own shots, and locked tracks take no clips`, 'error');
  };
  /** Shots go after the picked one, else at the cut nearest to the playhead. */
  const paste = (at: number = liveT, onto: string | undefined = pickedTrack?.id) => {
    if (!board) return;
    if (!sequence) { pasteItems(board, at); return; }
    const picked = shots.filter((r) => selection.shots.includes(r.id)).map((r) => r.index);
    pasteItems(board, at, picked.length ? Math.max(...picked) : KotOR.pasteAfter(sequence, at), onto);
  };

  /** All of the shots when one is picked, else all of the keys and clips that are not locked. */
  const selectAll = () => {
    if (!sequence) return;
    setSelection(selection.shots.length ? pick('shots', ...shots.map((r) => r.id)) : {
      shots: [], keys: camera?.locked ? [] : shownKeys.map(({ key }) => key.id),
      clips: KotOR.clipTracks(sequence).filter((track) => !track.locked).flatMap((track) => (track.clips as Clip[]).map((clip) => clip.id)),
    });
  };

  /** Copies of shots go after the last of them, and of the rest right after they end. */
  const duplicate = (items: SequenceItems = selection) => {
    if (!sequence || !(items.shots.length || items.clips.length)) return;
    const free = changeable(items);
    if (!free) return;
    pasteItems(KotOR.copyItems(sequence, free), itemsEnd(free), Math.max(...shots.filter((r) => free.shots.includes(r.id)).map((r) => r.index)));
  };

  const undo = () => { if (Director().undo()) refresh(); };
  const redo = () => { if (Director().redo()) refresh(); };

  /** From the map: select a key and hold the camera on it. */
  const selectKeyOnMap = (id: string) => {
    if (!KotOR.findKey(sequence, id)) return;
    setSelection(pick('keys', id));
    if (!busy) scrub(KotOR.keyViewTime(sequence!, id));
  };

  /** From the scale beside the map: a key raised or lowered. */
  const raiseKeyOnMap = (id: string, z: number, drag?: number) => {
    if (busy || refuseLocked(camera)) return;
    guard(() => {
      Director().edit((s) => { const key = KotOR.findKey(s, id)?.key; if (key) key.pos[2] = Math.round(z * 1000) / 1000; }, `raise:${id}:${drag ?? 'keys'}`, drag !== undefined);
      refresh();
    });
  };

  /** From the map: a key dragged to a new spot (its height stays). */
  const moveKeyOnMap = (id: string, x: number, y: number) => {
    const key = KotOR.findKey(sequence, id)?.key;
    if (busy || !key) return;
    editKey(id, { pos: [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000, key.pos[2]] });
  };

  /** From the map: the key's turn handle dragged round (tilt and roll stay). */
  const turnKeyOnMap = (id: string, heading: number) => {
    if (busy) return;
    editCamera((s) => { const key = KotOR.findKey(s, id)?.key; if (key) KotOR.turnKeyTo(key, heading); }, `turn:${id}`);
  };

  const setCameraMode = (next: DirectorCameraMode) => guard(() => {
    blurUi();
    if (!Director().setCameraMode(next, liveT)) {
      toast(next === 'sequence' ? 'Add a shot of your own first: the sequence has nowhere to hold the camera'
        : 'The camera can only be moved in the open world (not in a menu, conversation or load)', 'error');
    }
  });

  /** Say what was added, and leave the camera flying or hand it back, as set in the Add menu. */
  const added = (label: string) => {
    refresh();
    if (Director().cameraMode !== 'fly') toast(label, 'success');
    else if (prefs.afterKey === 'player') { Director().setCameraMode('player'); toast(`${label}. Back on the player camera`, 'success'); }
    else toast(`${label}. Still flying: Esc or Player returns to your character`, 'success');
  };

  /** Add a shot of the view (or one the game films), after shot `after`, the picked shot or the picked key's, else at the end. */
  const addShot = (after?: number, game = false, placed?: PlacedCamera) => guard(() => {
    if (refuseLocked(camera)) return;
    const picked = shots.find((r) => r.id === onlyOne(selection, 'shots')) ?? KotOR.findKey(sequence, onlyOne(selection, 'keys'))?.range;
    if (Director().state === 'scrub') Director().release();
    const id = Director().addShotFromView(after ?? picked?.index, undefined, game, placed?.view);
    setSelection(pick('shots', id));
    const range = KotOR.shotRanges(Director().sequence).find((r) => r.id === id)!;
    if (placed) {
      // Hold it, so it can be seen and flown on from.
      Director().seek(range.start);
      refresh();
      toast(`Shot ${range.index + 1} added from placed camera ${placed.id}`, 'success');
      return;
    }
    added(`Shot ${range.index + 1} added, ${range.shot.length.toFixed(1)} s long`);
  });

  /** Add a key from the view, at the playhead or at `at`. */
  const addKey = (at: number = liveT) => guard(() => {
    if (refuseLocked(camera)) return;
    if (KotOR.isGameShot(KotOR.shotAt(shots, at)?.shot)) { toast('The game films this shot, so it takes no keys', 'error'); return; }
    if (Director().state === 'scrub') Director().release();
    const first = !shots.length;
    const { key, replaced } = Director().addKeyAtPlayhead(at);
    if (first) { setSelection(pick('shots', KotOR.shotRanges(Director().sequence)[0].id)); added('Shot 1 added'); return; }
    setSelection(pick('keys', key.id));
    added(`Key ${keyNumber(key.id)} ${replaced ? 'replaced' : 'added'} at ${KotOR.findKey(Director().sequence, key.id)!.t.toFixed(1)} s`);
  });

  /** Replace a key's position and aim with what the screen shows now, keeping its time and easing. */
  const updateKeyFromView = (id: string, placed?: PlacedCamera) => guard(() => {
    if (refuseLocked(camera)) return;
    if (Director().state === 'scrub') Director().release();
    Director().updateKeyFromView(id, placed?.view);
    setSelection(pick('keys', id));
    if (placed) Director().seek(KotOR.keyViewTime(Director().sequence!, id));
    refresh();
    toast(`Key ${keyNumber(id)} updated from ${placed ? `placed camera ${placed.id}` : 'the view'}`, 'success');
  });

  /** The area's own cameras, each shown in the game view while it is pointed at. */
  const placedEntries = (run: (placed: PlacedCamera) => void): MenuEntry[] => {
    const cameras = Director().placedCameras();
    if (!cameras.length) return [{ heading: 'This area has no placed cameras' }];
    return cameras.map((placed) => ({ label: `Camera ${placed.id}`, hint: `${Math.round(placed.view.fov ?? KotOR.DEFAULT_FOV)}\u00b0 lens`, view: placed.view, run: () => run(placed) }));
  };
  /** The same for a placed camera clicked on the map. */
  const placedOnMap = (placed: PlacedCamera, x: number, y: number) => {
    if (busy) return;
    const id = onlyOne(selection, 'keys');
    openMenu(`Camera ${placed.id}`, cameraLocked && camera ? unlockEntries(camera) : [
      { heading: `Placed camera ${placed.id}` },
      { label: 'New shot from it', view: placed.view, run: () => addShot(undefined, false, placed) },
      ...(id ? [{ label: `Use it for key ${keyNumber(id)}`, view: placed.view, run: () => updateKeyFromView(id, placed) }] : []),
    ], x, y);
  };

  /** Set when Save asked for a name first: committing the name then saves. */
  const saveAfterName = useRef(false);

  const save = async () => {
    const t = Director().sequence;
    if (!t) return;
    // A sequence that was never named gets a name before its first save.
    if (!Director().savedName && (!t.name.trim() || t.name === 'Untitled')) {
      saveAfterName.current = true;
      setNamingSequence(true);
      toast('Name the sequence, then press Enter to save it');
      return;
    }
    try {
      if (Director().savedName !== t.name && await Director().isSaved(t.name)
        && !window.confirm(`A saved sequence is already called "${t.name}". Replace it?`)) return;
      await Director().save();
      reloadSaved();
      toast(`Saved "${Director().sequence?.name}"`, 'success');
    } catch (error) { report(error); }
  };

  /** Name the open sequence (a saved one is renamed in the library too). */
  const nameSequence = async (name: string) => {
    setNamingSequence(false);
    try {
      await Director().renameSequence(name);
      refresh();
      reloadSaved();
      if (saveAfterName.current) { saveAfterName.current = false; await save(); }
    } catch (error) { saveAfterName.current = false; report(error); }
  };

  const renameSaved = async (from: string, to: string) => {
    setRenaming(null);
    try { await Director().rename(from, to); reloadSaved(); refresh(); toast(`Renamed to "${to}"`, 'success'); } catch (error) { report(error); }
  };

  const openSaved = async (name: string) => {
    try { await Director().open(name); refresh(); toast(`Opened "${name}"`); } catch (error) { report(error); }
  };

  const deleteSaved = async (name: string) => {
    if (!window.confirm(`Delete the saved sequence "${name}"?`)) return;
    try { await Director().remove(name); reloadSaved(); } catch (error) { report(error); }
  };

  const applyJson = () => {
    if (!json) return;
    try { Director().importJson(json.text); setJson(null); refresh(); toast('Sequence updated from JSON', 'success'); }
    catch (error) { setJson({ ...json, error: String((error as Error)?.message ?? error) }); }
  };

  const downloadJson = () => {
    const text = Director().exportJson();
    if (!text || text === 'null') return;
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(sequence?.name || 'sequence').replace(/[^\w-]+/g, '_')}.machinima.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const importFile = (file: File | undefined) => {
    if (!file) return;
    file.text().then((text) => { Director().importJson(text); refresh(); toast(`Imported "${Director().sequence?.name}"`, 'success'); }).catch(report);
  };

  const catalog: MachinimaPreset[] = useMemo(() => (open ? Director().presetCatalog() : []), [open]);
  const currentModule = open ? Director().currentModule() : null;
  // Tags a clip can name here; looked up again when the area changes or something else is picked.
  const lookedAt = onlyOne(selection, 'clips') ?? onlyOne(selection, 'shots') ?? onlyOne(selection, 'keys') ?? selection.track ?? selection.transition;
  const sceneTags = useMemo(() => (open ? Director().sceneTags() : []), [open, currentModule, lookedAt]);
  const titleOf = (track: SequenceTrack) => trackTitle(track, sequence, sceneTags).name;

  const usePreset = async (preset: MachinimaPreset, travel: boolean) => {
    const name = preset.sequence.name;
    setTravelling(travel ? name : null);
    try {
      await Director().loadPreset(name, { travel });
      refresh();
      toast(travel ? `"${name}" is on its mark. Press F9 to record.` : `Loaded "${name}"`, 'success');
    } catch (error) { report(error); }
    finally { setTravelling(null); }
  };

  // A menu or the capture settings never outlive the studio or a take.
  useEffect(() => { if (!open || busy) { setMenu(null); setCapturing(false); } }, [open, busy]);
  // A press outside the capture settings closes them (the button that opened them does so itself).
  useEffect(() => {
    if (!capturing) return;
    const onPress = (e: PointerEvent) => { if (!(e.target as Element).closest?.('.mcapture, .mcapture-open')) setCapturing(false); };
    window.addEventListener('pointerdown', onPress, true);
    return () => window.removeEventListener('pointerdown', onPress, true);
  }, [capturing]);

  // --- hotkeys ----------------------------------------------------------------

  // The latest handlers, for the window listener below (it is added once per open).
  const removePicked = () => {
    if (!selection.transition) removeItems();
    else if (!refuseLocked(camera)) setTransition(selection.transition, undefined);
  };
  const toggleBefore = () => pickCompare(comparing ? 'after' : 'before');
  const editKeys = useRef({ addShot, addKey, splitPicked, removePicked, duplicate, copyPicked, cutPicked, paste, selectAll, setRange, clearRange, goToRange, jumpKey, undo, redo, menu, capturing, toggleBefore });
  editKeys.current = { addShot, addKey, splitPicked, removePicked, duplicate, copyPicked, cutPicked, paste, selectAll, setRange, clearRange, goToRange, jumpKey, undo, redo, menu, capturing, toggleBefore };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && (e.key === 'M' || e.key === 'm')) {
        e.preventDefault();
        // Not the game's: M opens the map there, whatever is held with it.
        e.stopPropagation();
        setOpen((v) => !v);
        return;
      }
      // An open menu has the keys.
      if (!open || e.repeat || editKeys.current.menu) return;
      if (e.code === 'F9') {
        e.preventDefault();
        if (e.shiftKey) togglePreview(); else record();
      } else if (e.code === 'Escape' && editKeys.current.capturing) {
        e.preventDefault();
        e.stopPropagation();
        setCapturing(false);
      } else if (e.code === 'Escape' && Director().state !== 'idle') {
        e.preventDefault();
        e.stopPropagation();
        Director().stop();
      } else if (e.code === 'Escape' && Director().cameraMode === 'fly' && Director().setCameraMode('player')) {
        // Out of the fly camera before the game sees Esc (it would open the menu).
        e.preventDefault();
        e.stopPropagation();
      } else if (!typingTarget(e.target)) {
        // Editing shortcuts; only while nothing plays, and never while typing in a field.
        const editable = Director().state === 'idle' || Director().state === 'scrub';
        const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
        const ctrl = (e.ctrlKey || e.metaKey) && !e.altKey;
        const z = e.code === 'KeyZ';
        let handled = true;
        if (!editable) handled = false;
        else if ((e.ctrlKey || e.metaKey) && !e.altKey && (z || e.code === 'KeyY')) {
          if (e.code === 'KeyY' || e.shiftKey) editKeys.current.redo(); else editKeys.current.undo();
        } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyD') editKeys.current.duplicate();
        else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyK') editKeys.current.splitPicked();
        else if (ctrl && !e.shiftKey && e.code === 'KeyA') editKeys.current.selectAll();
        else if (ctrl && !e.shiftKey && e.code === 'KeyX') editKeys.current.cutPicked();
        else if (ctrl && !e.shiftKey && e.code === 'KeyV') editKeys.current.paste();
        // Text picked on the page is copied as usual.
        else if (ctrl && !e.shiftKey && e.code === 'KeyC' && !window.getSelection()?.toString()) editKeys.current.copyPicked();
        else if (ctrl && e.shiftKey && e.code === 'KeyX') editKeys.current.clearRange();
        else if (plain && (e.code === 'KeyI' || e.code === 'KeyO')) {
          const point = e.code === 'KeyI' ? 'in' : 'out';
          if (e.shiftKey) editKeys.current.goToRange(point); else editKeys.current.setRange(point);
        } else if (plain && !e.shiftKey && e.code === 'KeyN') editKeys.current.addShot();
        else if (plain && !e.shiftKey && e.code === 'KeyK') editKeys.current.addKey();
        else if (plain && !e.shiftKey && e.code === 'KeyB') editKeys.current.toggleBefore();
        else if (plain && (e.code === 'Delete' || e.code === 'Backspace')) editKeys.current.removePicked();
        else if (plain && e.code === 'BracketLeft') editKeys.current.jumpKey(-1);
        else if (plain && e.code === 'BracketRight') editKeys.current.jumpKey(1);
        else handled = false;
        if (handled) { e.preventDefault(); e.stopPropagation(); }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, record, togglePreview]);

  // --- pieces -----------------------------------------------------------------

  const takes: MachinimaTake[] = Director().takes;
  const options = sequence?.options ?? {};
  const countdownSeconds = options.countdown ?? 5;

  const countdownOverlay = state === 'countdown' && status.countdown > 0 && (
    <div className="mcount" aria-live="assertive">
      <div className="mcount-ring">
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle className="mcount-track" cx="60" cy="60" r="54" />
          <circle key={status.countdown} className="mcount-arc" cx="60" cy="60" r="54" />
        </svg>
        <span className="mcount-number">{status.countdown}</span>
      </div>
      <div className="mcount-label">{status.mode === 'external' ? 'Start OBS recording now' : 'Recording starts in'}</div>
      <div className="mcount-sub">{status.sequenceName} · Esc to cancel</div>
    </div>
  );

  const toastStack = toasts.length > 0 && (
    <div className="mtoasts" role="status">
      {toasts.map((t) => (
        <div key={t.id} className={`mtoast is-${t.kind}`} onClick={() => setToasts((l) => l.filter((x) => x.id !== t.id))}>
          <span className="mtoast-dot" />
          <span className="mtoast-text">{t.text}</span>
        </div>
      ))}
    </div>
  );

  if (!open) return <>{countdownOverlay}{toastStack}</>;

  // During a take only a small bar stays (and nothing at all for OBS).
  if (taking) {
    if (status.mode === 'external') return <>{countdownOverlay}</>;
    const part = range ?? { start: 0, end: duration };
    const length = part.end - part.start;
    const progress = length > 0 ? Math.max(0, Math.min(1, (liveT - part.start) / length)) : 0;
    return (
      <>
        {countdownOverlay}
        {state === 'playing' && (
          <div className="mtakebar" onKeyDown={stopKeys}>
            <span className={`mtakebar-badge${status.recording ? ' is-rec' : ''}`}>
              <span className="mdot" />{status.recording ? 'REC' : 'TAKE'}
            </span>
            <span className="mtakebar-name">{status.sequenceName}</span>
            <span className="mtakebar-time">{timecode(liveT - part.start, true)}<em> / {timecode(length, true)}</em></span>
            <button type="button" className="mbtn mbtn-ghost mbtn-sm" onClick={() => Director().stop()} title="Esc">
              <IconStop size={12} /> Stop
            </button>
            <span className="mtakebar-progress" style={{ transform: `scaleX(${progress})` }} />
          </div>
        )}
      </>
    );
  }

  const many = itemCount(selection) > 1 ? selection : undefined;
  const selectedShot = shots.find((r) => r.id === onlyOne(selection, 'shots'));
  const selectedTransition = shots.find((r) => r.id === selection.transition);
  const selectedKey = shownKeys.find(({ key }) => key.id === onlyOne(selection, 'keys'));
  const selectedClip = KotOR.findClip(sequence, onlyOne(selection, 'clips'));

  // --- menus ------------------------------------------------------------------

  const actorTracks = (sequence?.tracks ?? []).filter((track) => track.kind === 'actor');

  /** The clips a kind of track takes, to add at `t` (on track `on`, when that is given). */
  const clipItems = (kind: TrackKind, t: number, on?: string): MenuEntry[] => [
    ...(kind === 'overlay' ? [
      ...KotOR.TITLE_STYLES.map(({ id, label, hint }): MenuEntry => ({ label, hint, run: () => addTitle(id, t, on) })),
      'line' as const,
      { label: 'Watermark', hint: 'The logo at the bottom right for the whole sequence', disabled: !!watermark, run: editWatermark },
    ] : []),
    ...KotOR.clipTypesOn(kind).filter((type) => type !== 'title').map((type): MenuEntry => ({ label: KotOR.CLIP_INFO[type].label, hint: KotOR.CLIP_INFO[type].hint, run: () => addClip(type, t, on) })),
    ...(kind === 'overlay' ? [
      'line' as const,
      { label: 'Fade out to black', hint: 'Then black until the end', run: () => addFade('out', t, on) },
      { label: 'Fade in from black', run: () => addFade('in', t, on) },
    ] : []),
  ];

  const boardName = board ? describe({ shots: board.shots.length, keys: board.keys.length, clips: board.clips.length }).toLowerCase() : '';
  /** Paste, when something was copied. */
  const pasteEntry = (t: number, onto?: string): MenuEntry[] => (board ? [{
    label: `Paste ${boardName}`, hint: board.shots.length ? 'After the picked shot, or at the nearest cut' : `From ${t.toFixed(2)} s`, shortcut: t === liveT ? 'Ctrl V' : undefined, run: () => paste(t, onto),
  }] : []);
  const cutCopy = (items: SequenceItems, noCut = false): MenuEntry[] => [
    { label: 'Cut', shortcut: 'Ctrl X', disabled: noCut, run: () => cutPicked(items) },
    { label: 'Copy', shortcut: 'Ctrl C', run: () => copyPicked(items) },
  ];

  /** What can be done with several things at once. */
  const manyEntries = (items: SequenceItems): MenuEntry[] => [
    { heading: `${describe(tally(items))} picked` },
    ...cutCopy(items),
    { label: 'Duplicate', shortcut: 'Ctrl D', disabled: !items.shots.length && !items.clips.length, run: () => duplicate(items) },
    { label: 'Set in and out points here', hint: 'Previews and takes then play only this part', run: () => markItems(items) },
    'line',
    { label: 'Delete', shortcut: 'Del', danger: true, run: () => removeItems(items) },
  ];

  const trackKinds: MenuEntry[] = [
    { label: 'Overlay track', hint: 'For titles, images, bars and fades over the picture', run: () => addLayer('overlay') },
    { label: 'Effects track', hint: 'For filters and slow motion', run: () => addLayer('effects') },
    { label: 'Sound track', hint: 'For music, effects and voice lines, and for turning the game\u2019s own down', run: () => addLayer('sound') },
    { label: 'Actor track', hint: 'For what someone in the scene does', run: addActor },
  ];

  const rulerEntries = (t: number): MenuEntry[] => [
    { heading: `At ${t.toFixed(2)} s` },
    { label: 'Set in point', hint: 'Previews and takes start here', shortcut: t === liveT ? 'I' : undefined, disabled: !duration, run: () => setRange('in', t) },
    { label: 'Set out point', hint: 'Previews and takes end here', shortcut: t === liveT ? 'O' : undefined, disabled: !duration, run: () => setRange('out', t) },
    { label: 'Clear in and out points', hint: 'Play the whole sequence', shortcut: 'Ctrl Shift X', disabled: !sequence?.range, run: clearRange },
    'line',
    ...addEntries(t),
  ];

  /** Everything that can be added at `t`. */
  const addEntries = (t: number): MenuEntry[] => [
    ...pasteEntry(t),
    { label: 'Shot from this view', hint: 'A new shot after the picked one, or at the end', shortcut: 'N', disabled: camera?.locked, run: () => addShot() },
    { label: 'Shot by the game\u2019s camera', hint: 'Filmed by the camera of play, or of a cutscene that runs', disabled: camera?.locked, run: () => addShot(undefined, true) },
    { label: 'Shot from a placed camera', hint: 'Starts where one of the area\u2019s own cameras is', disabled: camera?.locked || busy, items: placedEntries((placed) => addShot(undefined, false, placed)) },
    'line',
    { heading: `Add at ${t.toFixed(2)} s` },
    { label: 'Key from this view', hint: 'A camera key where the camera is now', shortcut: t === liveT ? 'K' : undefined, disabled: camera?.locked, run: () => addKey(t) },
    { label: 'Overlay', items: clipItems('overlay', t) },
    { label: 'Effect', items: clipItems('effects', t) },
    { label: 'Sound', items: clipItems('sound', t) },
    ...(actorTracks.length
      ? actorTracks.map((track): MenuEntry => ({ label: titleOf(track), disabled: track.locked, items: clipItems('actor', t, track.id) }))
      : [{ label: 'Your character', items: clipItems('actor', t) }]),
    'line',
    { label: 'New track', items: trackKinds },
  ];

  const keyOptions: MenuEntry[] = [
    { heading: 'After adding a shot or key' },
    { label: 'Keep flying', checked: prefs.afterKey === 'fly', run: () => setPref('afterKey', 'fly') },
    { label: 'Return to player', checked: prefs.afterKey === 'player', run: () => setPref('afterKey', 'player') },
  ];

  const startNaming = (next: Selection, id: string) => { setSelection(next); setPref('inspector', true); setNaming(id); };

  const unlockEntries = (track: SequenceTrack): MenuEntry[] => [
    { heading: `${titleOf(track)} is locked` }, { label: 'Unlock', run: () => setTrack(track.id, { locked: false }) },
  ];

  const shotEntries = (range: ShotRange, t: number): MenuEntry[] => {
    if (camera?.locked) return unlockEntries(camera);
    const items = pick('shots', range.id);
    const inside = KotOR.canSplitAt(shots, t);
    const byGame = KotOR.isGameShot(range.shot);
    return [
      { heading: `${shotTitle(range)}, at ${t.toFixed(2)} s` },
      { label: 'Key from this view', hint: 'A camera key where the camera is now', disabled: byGame, run: () => addKey(t) },
      { label: 'Split here', shortcut: 'Ctrl K', disabled: !inside, run: () => splitShot(t) },
      { label: 'Trim start to here', disabled: !inside, run: () => trimShotStart(range, t - range.start) },
      { label: 'Trim end to here', disabled: !inside, run: () => setShotLength(range.id, t - range.start) },
      'line',
      ...(shots.length > 1 ? [
        { label: 'Move earlier', disabled: range.index === 0, run: () => moveShot(range.id, range.index - 1) },
        { label: 'Move later', disabled: range.index === shots.length - 1, run: () => moveShot(range.id, range.index + 1) },
        'line' as const,
      ] : []),
      { label: 'Filmed by', items: [
        { label: 'Its own keys', checked: !byGame, run: () => filmShot(range, 'own') },
        { label: 'The game\u2019s camera', hint: 'The camera of play, or of a cutscene that runs', checked: byGame, run: () => filmShot(range, 'game') },
      ] },
      ...(range.index ? [{ label: 'Transition in', items: transitionEntries(range) }] : []),
      { label: 'New shot after this', hint: 'From where the camera is now', shortcut: 'N', run: () => addShot(range.index) },
      { label: 'Duplicate', hint: 'The camera only; its clips stay with this one', shortcut: 'Ctrl D', run: () => duplicate(items) },
      ...cutCopy(items),
      ...pasteEntry(t),
      { label: 'Set in and out points here', hint: 'Previews and takes then play only this shot', run: () => markItems(items) },
      { label: 'Rename', run: () => startNaming(items, range.id) },
      'line',
      { label: 'Delete shot', hint: 'With the clips during it; later shots move up', shortcut: 'Del', danger: true, run: () => removeItems(items) },
    ];
  };

  /** The choices of transition into a shot; picking one also picks the transition, to set it up. */
  const transitionEntries = (range: ShotRange): MenuEntry[] => {
    const now = transitionId(KotOR.transitionInto(range));
    const choose = (id: string) => {
      const next = changeTransition(range, id);
      setTransition(range.id, next);
      if (!next) return;
      setSelection(pickTransition(range.id));
      setPref('inspector', true);
    };
    return [
      { label: 'None (cut)', checked: !now, run: () => choose('') },
      ...TRANSITIONS.map(({ id, label, hint }) => ({ label, hint, checked: now === id, run: () => choose(id) })),
    ];
  };

  const cutEntries = (range: ShotRange): MenuEntry[] => {
    if (camera?.locked) return unlockEntries(camera);
    const { transition } = range.shot;
    return [
      { heading: `${shotTitle(shots[range.index - 1])} to ${shotTitle(range)}` },
      ...transitionEntries(range),
      ...(transition ? ['line' as const, { label: 'Use for every cut', hint: 'Put this transition on all of the sequence\u2019s cuts', disabled: shots.length < 3, run: () => editCamera((s) => {
        for (const other of KotOR.shotRanges(s)) if (other.index) other.shot.transition = { ...JSON.parse(JSON.stringify(transition)), length: Math.min(transition.length, other.shot.length) };
      }) }] : []),
    ];
  };

  const keyEntries = (id: string): MenuEntry[] => {
    if (camera?.locked) return unlockEntries(camera);
    const items = pick('keys', id);
    return [
      { label: 'Update from this view', hint: 'Take the position and aim the camera has now', run: () => updateKeyFromView(id) },
      { label: 'Use a placed camera', hint: 'Take the view of one of the area\u2019s own cameras', disabled: busy, items: placedEntries((placed) => updateKeyFromView(id, placed)) },
      { label: 'Easing', items: EASES.map((e) => ({ label: e.label, hint: e.hint, checked: (KotOR.findKey(sequence, id)?.key.ease ?? 'linear') === e.id, run: () => editKey(id, { ease: e.id }) })) },
      'line',
      ...cutCopy(items),
      'line',
      { label: 'Delete key', shortcut: 'Del', danger: true, run: () => removeItems(items) },
    ];
  };

  const clipEntries = (id: string, t: number): MenuEntry[] => {
    const { clip, track } = KotOR.findClip(sequence, id)!;
    const locked = !!track.locked;
    const items = pick('clips', id);
    const others = KotOR.clipTracks(sequence).filter((other) => other.kind === track.kind && other !== track);
    return [
      ...(locked ? [...unlockEntries(track), 'line' as const] : []),
      ...(KotOR.isSpan(clip) ? [
        { label: 'Fit to shot', hint: 'Start and end with the shot it starts in', disabled: locked || !shots.length, run: () => fitClip(id, 'shot') },
        { label: 'Fit to sequence', hint: 'Last from start to end, also when the shots change', disabled: locked || !shots.length || KotOR.isWhole(clip), run: () => fitClip(id, 'sequence') },
        { label: `Split at ${t.toFixed(2)} s`, hint: 'In two clips that follow on from each other. Ctrl K splits at the playhead', disabled: locked || !KotOR.canSplitClip(clip, t), run: () => splitClip(id, t) },
        ...(clip.type === 'sound' && clip.sound ? [
          { label: 'Add volume point here', disabled: locked, run: () => editClip(id, (x) => { KotOR.addVolumePoint(x, KotOR.fileTime(x, t)); }, 'point-add') },
          { label: 'Dip under voices', hint: 'Turn it down wherever a voice on the sound tracks plays over it', disabled: locked, run: () => dipUnderVoices(id) },
        ] : []),
      ] : [{ label: 'Run now', hint: 'Try this clip on its own', disabled: KotOR.clipProblems(clip, sequence).length > 0, run: () => runClip(id) }]),
      ...(others.length ? [{ label: 'Move to track', disabled: locked, items: others.map((other) => ({ label: titleOf(other), disabled: other.locked, run: () => moveToTrack(id, other.id) })) }] : []),
      'line',
      { label: 'Duplicate', shortcut: 'Ctrl D', disabled: locked, run: () => duplicate(items) },
      ...cutCopy(items, locked),
      { label: 'Set in and out points here', hint: 'Previews and takes then play only this part', disabled: !duration, run: () => markItems(items) },
      'line',
      { label: 'Delete clip', shortcut: 'Del', danger: true, disabled: locked, run: () => removeItems(items) },
    ];
  };

  const trackEntries = (track: SequenceTrack): MenuEntry[] => [
    ...(track.kind === 'camera'
      ? [{ label: 'New shot at the end', hint: 'From where the camera is now', disabled: track.locked, run: () => addShot(shots.length - 1) }]
      : [{ label: 'Add clip', disabled: track.locked, items: [{ heading: `At ${liveT.toFixed(2)} s` }, ...clipItems(track.kind, liveT, track.id)] }]),
    'line',
    ...(track.kind === 'camera' ? [] : [
      { label: track.muted ? 'Unmute' : 'Mute', hint: 'Takes and previews skip a muted track', run: () => setTrack(track.id, { muted: !track.muted }) },
      { label: track.follow === false ? 'Follow the shots' : 'Stay put when shots change', hint: 'Whether its clips move along when a shot gets longer, shorter or moves', run: () => setTrack(track.id, { follow: track.follow === false }) },
    ]),
    { label: track.locked ? 'Unlock' : 'Lock', hint: 'What is on a locked track stays as it is', run: () => setTrack(track.id, { locked: !track.locked }) },
    { label: 'Rename', run: () => startNaming(pickTrack(track.id), track.id) },
    ...(track.kind === 'camera' ? [] : ['line' as const, { label: 'Delete track', hint: 'With its clips', danger: true, disabled: track.locked, run: () => removeTrack(track) }]),
  ];

  const openMenu = (label: string, entries: MenuEntry[], x: number, y: number, above = false) =>
    setMenu({ id: ++menuId.current, label, entries, x, y, above });

  /** A right click on the timeline: pick what it was on, and list what can be done there. */
  const timelineMenu = (target: MenuTarget, x: number, y: number) => {
    const kind = target.kind === 'key' ? 'keys' : target.kind === 'clip' ? 'clips' : target.kind === 'shot' ? 'shots' : undefined;
    if (kind && itemCount(selection) > 1 && selection[kind].includes((target as { id: string }).id)) {
      openMenu('Picked', manyEntries(selection), x, y);
    } else if (target.kind === 'key') { setSelection(pick('keys', target.id)); openMenu('Key', keyEntries(target.id), x, y); }
    else if (target.kind === 'clip') { setSelection(pick('clips', target.id)); openMenu('Clip', clipEntries(target.id, target.t), x, y); }
    else if (target.kind === 'shot') { setSelection(pick('shots', target.id)); openMenu('Shot', shotEntries(shots.find((r) => r.id === target.id)!, target.t), x, y); }
    else if (target.kind === 'cut') {
      const range = shots.find((r) => r.id === target.id)!;
      setSelection(KotOR.transitionInto(range) ? pickTransition(range.id) : pick('shots', range.id));
      openMenu('Transition', cutEntries(range), x, y);
    }
    else if (target.kind === 'trackName') { setSelection(pickTrack(target.id)); openMenu('Track', trackEntries(KotOR.findTrack(sequence, target.id)!), x, y); }
    else if (target.kind === 'track') {
      const track = KotOR.findTrack(sequence, target.id)!;
      const { t } = target;
      openMenu(track.kind === 'camera' ? 'Camera' : 'Add a clip', track.locked ? unlockEntries(track)
        : track.kind === 'camera' ? [
          { label: shots.length ? 'New shot at the end' : 'New shot', hint: 'From where the camera is now', shortcut: 'N', run: () => addShot(shots.length - 1) },
          { label: 'Shot by the game\u2019s camera', hint: 'Filmed by the camera of play, or of a cutscene that runs', run: () => addShot(shots.length - 1, true) },
          { label: 'Shot from a placed camera', hint: 'Starts where one of the area\u2019s own cameras is', disabled: busy, items: placedEntries((placed) => addShot(shots.length - 1, false, placed)) },
          ...pasteEntry(t), 'line', ...keyOptions,
        ] : [{ heading: `${titleOf(track)}, add at ${t.toFixed(2)} s` }, ...pasteEntry(t, track.id), ...clipItems(track.kind, t, track.id)], x, y);
    } else if (target.kind === 'ruler') openMenu('Timeline', rulerEntries(target.t), x, y);
    else if (target.kind === 'rest') openMenu('Add', addEntries(target.t), x, y);
  };

  const loadedPreset = catalog.find((p) => p.sequence.name === sequence?.name);
  const graphics = sequence?.graphics ?? {};
  const graphicsOn = Object.keys(graphics).length > 0;

  // --- library ----------------------------------------------------------------

  const library = prefs.library && (
    <aside className="mpane mlibrary" onKeyDown={stopKeys} onKeyUp={stopKeys}>
      <header className="mpane-head">
        <span className="mpane-title"><IconLibrary size={14} /> Library</span>
        <Segmented size="sm" value={prefs.libraryTab} onChange={(v) => setPref('libraryTab', v)} options={[
          { id: 'presets', label: `Presets ${catalog.length}` },
          { id: 'saved', label: `Saved ${saved.length}` },
          { id: 'takes', label: `Takes ${takes.length}` },
        ]} />
      </header>

      <div className="mpane-body">
        {prefs.libraryTab === 'presets' && (
          <div className="mcards">
            {catalog.length === 0 && <div className="mempty">No presets for this game yet.</div>}
            {catalog.map((preset) => {
              const t = preset.sequence;
              const here = currentModule === t.module?.toLowerCase();
              const loaded = loadedPreset === preset;
              const going = travelling === t.name;
              return (
                <article key={t.name} className={`mcard${loaded ? ' is-loaded' : ''}`}>
                  <div className="mcard-body">
                    <div className="mcard-title">{t.name}</div>
                    <div className="mcard-loc">
                      <IconPin size={11} /> {preset.location}
                      {here && <span className="mbadge is-here">Here</span>}
                    </div>
                    <div className="mcard-meta">
                      <span>{timecode(KotOR.sequenceDuration(t))}</span>
                      <span className="msep" />
                      <span>{filmedBy(t)}</span>
                    </div>
                    <div className="mchips">{preset.tags.map((tag) => <span key={tag} className="mchip">{tag}</span>)}</div>
                  </div>
                  {t.description && <p className="mcard-desc">{t.description}</p>}
                  <div className="mcard-actions">
                    <button type="button" className="mbtn mbtn-ghost mbtn-sm" onClick={() => usePreset(preset, false)} disabled={!!travelling}>
                      Load
                    </button>
                    <button type="button" className="mbtn mbtn-primary mbtn-sm" onClick={() => usePreset(preset, true)} disabled={!!travelling}
                      title={here ? 'Load it and stand on its mark' : `Travel to ${t.module} and stand on its mark`}>
                      {going ? <><span className="mspinner" /> Travelling…</> : here ? <><IconTarget size={12} /> Stand on mark</> : <><IconTravel size={12} /> Go there</>}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {prefs.libraryTab === 'saved' && (
          <div className="mlist">
            {saved.length === 0 && <div className="mempty">Saved sequences live in this browser. Build one and press Save.</div>}
            {saved.map((name) => (
              <div key={name} className={`mlist-row${Director().savedName === name ? ' is-loaded' : ''}`}>
                {renaming === name ? (
                  <span className="mlist-rename"><IconFilm size={14} />
                    <CommitInput value={name} label={`New name for "${name}"`} autoFocus onCommit={(to) => renameSaved(name, to)} onCancel={() => setRenaming(null)} />
                  </span>
                ) : (
                  <button type="button" className="mlist-main" onClick={() => openSaved(name)} onDoubleClick={() => setRenaming(name)}>
                    <IconFilm size={14} /><span>{name}</span>
                  </button>
                )}
                <IconButton title={`Rename "${name}"`} onClick={() => setRenaming(name)}><IconRename size={13} /></IconButton>
                <IconButton title={`Delete "${name}"`} className="mib-danger" onClick={() => deleteSaved(name)}><IconTrash size={13} /></IconButton>
              </div>
            ))}
          </div>
        )}
        {prefs.libraryTab === 'takes' && (
          <>
            {takes.length === 0
              ? <div className="mempty">No takes yet. Press <kbd>F9</kbd> to record one.</div>
              : <p className="mnote mtakes-note">Takes are lost when the page closes. Save the ones you want to keep.</p>}
            <div className="mtakes">
              {takes.slice().reverse().map((take) => (
                <div key={take.id} className="mtake">
                  {take.mimeType.includes('ivf') ? (
                    // Browsers cannot play IVF: no preview, save it instead.
                    <span className="mtake-thumb" title="Frame-by-frame take: save it to watch">IVF</span>
                  ) : (
                    <a className="mtake-thumb" href={take.url} target="_blank" rel="noreferrer" title="Watch">
                      <video src={`${take.url}#t=0.5`} muted preload="metadata" />
                      <span className="mtake-play"><IconPlay size={14} /></span>
                    </a>
                  )}
                  <div className="mtake-body">
                    <div className="mtake-name">{take.name}</div>
                    <div className="mtake-meta">{take.seconds.toFixed(1)} s · {megabytes(take.blob.size)}{take.wallSeconds ? ` · took ${take.wallSeconds.toFixed(0)} s` : ''}{take.mimeType.includes('ivf') ? (take.audio ? ' · with sound' : ' · silent') : ''}</div>
                  </div>
                  {take.mimeType.includes('ivf') && (
                    <IconButton title={take.audio ? 'Copy the ffmpeg command that joins the video and sound into a WebM' : 'Copy the ffmpeg command that turns the video into a WebM'}
                      onClick={() => copyFfmpegCommand(take)}><IconCopy size={14} /></IconButton>
                  )}
                  <IconButton title="Save to disk" onClick={() => Director().download(take).catch(report)}><IconDownload size={14} /></IconButton>
                  <IconButton title="Discard" className="mib-danger" onClick={() => { Director().discardTake(take.id); refresh(); }}><IconTrash size={13} /></IconButton>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <footer className="mpane-foot">
        <button type="button" className="mbtn mbtn-ghost mbtn-sm" onClick={() => { Director().create('Untitled'); refresh(); }}>
          <IconPlus size={12} /> New
        </button>
        <label className="mbtn mbtn-ghost mbtn-sm">
          <IconUpload size={12} /> Import
          <input type="file" accept=".json,application/json" hidden onChange={(e) => { importFile(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        <IconButton title="Export JSON" onClick={downloadJson} disabled={!sequence}><IconDownload size={14} /></IconButton>
        <IconButton title="Edit JSON" onClick={() => setJson({ text: Director().exportJson() ?? '', error: null })}><IconCode size={14} /></IconButton>
      </footer>
    </aside>
  );

  // --- inspector --------------------------------------------------------------

  /** The picked shot, key, clip or track, and only that. */
  const cameraLocked = !!camera?.locked;
  const lockedNote = cameraLocked && <p className="mnote mclip-hint">The camera track is locked. Unlock it on the timeline to change this.</p>;
  const selected = sequence && (
    <>
      {many && (
        <>
          <div className="mkeyhead">
            <span className="mkeyhead-icon">{many.shots.length ? <IconFilm size={12} /> : <IconKeyframe size={11} />}</span>
            <div>
              <div className="mkeyhead-title">{describe(tally(many))}</div>
              <div className="mkeyhead-sub">{itemsStart(many).toFixed(2)} to {itemsEnd(many).toFixed(2)} s</div>
            </div>
            <IconButton title="Go to the first of these" onClick={() => scrub(itemsStart(many))}><IconEye size={14} /></IconButton>
          </div>
          {many.keys.length > 0 && (
            <Section title="Easing">
              <EasePicker value={agreed(many.keys.map((id) => KotOR.findKey(sequence, id)!.key.ease ?? 'linear'))}
                onPick={(ease) => editCamera((s) => { for (const id of many.keys) KotOR.findKey(s, id)!.key.ease = ease; })} />
            </Section>
          )}
          {many.shots.length > 0 && (
            <Section title="Movement">
              <EasePicker value={agreed(shots.filter((r) => many.shots.includes(r.id)).map((r) => KotOR.shotEase(r.shot)))}
                onPick={(ease) => editCamera((s) => { for (const r of KotOR.shotRanges(s)) if (many.shots.includes(r.id)) KotOR.setShotEase(r.shot, ease); })} />
            </Section>
          )}
          <p className="mnote">Drag any of them on the timeline to move them all.</p>
          <div className="mrow">
            <button type="button" className="mbtn mbtn-danger mbtn-sm" title="Delete these (Delete)" onClick={() => removeItems(many)}><IconTrash size={12} /> Delete</button>
          </div>
        </>
      )}
      {selectedShot && (() => {
        const { id, shot, index, start, end } = selectedShot;
        const byGame = KotOR.isGameShot(shot);
        return (
          <>
            <div className="mkeyhead">
              <span className="mkeyhead-icon"><IconFilm size={12} /></span>
              <div>
                <div className="mkeyhead-title">{shotTitle(selectedShot)} <em>{shot.name ? `shot ${index + 1} ` : ''}of {shots.length}</em></div>
                <div className="mkeyhead-sub">{start.toFixed(2)} to {end.toFixed(2)} s</div>
              </div>
              <IconButton title="View the start of this shot" onClick={() => scrub(start)}><IconEye size={14} /></IconButton>
            </div>
            {lockedNote}
            <fieldset className="mclip-fields" disabled={cameraLocked}>
              <Section title="Shot">
                <label className="mfield mfield-wide">
                  <span className="mfield-label">Name</span>
                  <span className="mfield-box"><CommitInput key={id} value={shot.name ?? ''} placeholder={`Shot ${index + 1}`} maxLength={40}
                    autoFocus={naming === id} onCancel={() => setNaming(null)}
                    onCommit={(name) => { setNaming(null); editShot(id, (x) => { x.name = name; }, 'name'); }} /></span>
                </label>
                <CommitNumber key={id} label="Length" unit="s" step={0.5} min={KotOR.MIN_SHOT_SECONDS} value={shot.length} onCommit={(v) => setShotLength(id, v)} />
                <p className="mnote">Later shots and their clips move along with it.</p>
              </Section>
              {index > 0 && (
                <Section title="Transition in">
                  <TransitionEditor range={selectedShot} shots={shots} onChange={(transition, field) => setTransition(id, transition, field)} />
                </Section>
              )}
              <Section title="Filmed by">
                <Segmented size="sm" label="Filmed by" value={byGame ? 'game' : 'own'} onChange={(by) => filmShot(selectedShot, by)} options={[
                  { id: 'own', label: 'Its own keys' },
                  { id: 'game', label: 'Game camera', hint: 'The camera of play, or of a cutscene that runs' },
                ]} />
                {byGame && <p className="mnote">The camera follows play here, and a conversation or cutscene shows with its own camera.{shot.keys.length ? ' The shot\u2019s keys wait, unused.' : ''}</p>}
              </Section>
              {!byGame && (
                <>
                  <Section title="Movement">
                    {shot.keys.length < 2
                      ? <p className="mnote">The camera holds still. To make it move, fly to where it should end up and press <strong>Key</strong> (<kbd>K</kbd>).</p>
                      : <EasePicker value={KotOR.shotEase(shot)} onPick={(ease) => editShot(id, (x) => KotOR.setShotEase(x, ease), 'ease')} />}
                  </Section>
                  <Section title="Aim" aside={<Switch label="" checked={!!shot.aim} onChange={(on) => editShot(id, (x) => { if (on) x.aim = { tag: 'pc' }; else delete x.aim; }, 'aim')} />}>
                    {shot.aim
                      ? <AimFields aim={shot.aim} onChange={(aim, field) => editShot(id, (x) => { x.aim = aim; }, `aim-${field}`)} />
                      : <p className="mnote">Each key looks its own way. Turn this on to keep the camera on someone for the whole shot.</p>}
                  </Section>
                </>
              )}
              <FocusChoice focus={shot.focus} from="the sequence" onChange={(focus, field) => editShot(id, (x) => { if (focus === undefined) delete x.focus; else x.focus = focus; }, `focus-${field}`)} />
            </fieldset>
            <div className="mrow">
              <button type="button" className="mbtn mbtn-danger mbtn-sm" title="Delete shot (Delete)" disabled={cameraLocked} onClick={() => removeItems()}><IconTrash size={12} /> Delete</button>
            </div>
          </>
        );
      })()}
      {selectedTransition && (
        <>
          <div className="mkeyhead">
            <span className="mkeyhead-icon"><IconFade size={12} /></span>
            <div>
              <div className="mkeyhead-title">{KotOR.transitionName(selectedTransition.shot.transition!)}</div>
              <div className="mkeyhead-sub">{shotTitle(shots[selectedTransition.index - 1])} to {shotTitle(selectedTransition)} · {selectedTransition.start.toFixed(2)} s</div>
            </div>
            <IconButton title="View the middle of this transition" onClick={() => scrub(selectedTransition.start + KotOR.transitionInto(selectedTransition)!.length / 2)}><IconEye size={14} /></IconButton>
          </div>
          {lockedNote}
          <fieldset className="mclip-fields" disabled={cameraLocked}>
            <Section title="Transition">
              <TransitionEditor range={selectedTransition} shots={shots} onChange={(transition, field) => setTransition(selectedTransition.id, transition, field)} />
            </Section>
          </fieldset>
          <div className="mrow">
            <button type="button" className="mbtn mbtn-danger mbtn-sm" title="Delete transition (Delete)" disabled={cameraLocked} onClick={() => setTransition(selectedTransition.id, undefined)}><IconTrash size={12} /> Delete</button>
          </div>
        </>
      )}
      {selectedKey && (() => {
        const { key, range: at, t } = selectedKey;
        const look = key.look as Record<string, any>;
        const aims = 'tag' in look ? 'object' : 'point' in look ? 'point' : 'quat';
        return (
          <>
            <div className="mkeyhead">
              <span className="mkeyhead-icon"><IconKeyframe size={12} /></span>
              <div>
                <div className="mkeyhead-title">Key {keyNumber(key.id)} <em>of {shownKeys.length}</em></div>
                <div className="mkeyhead-sub">{shotTitle(at)} · {t.toFixed(2)} s</div>
              </div>
              <IconButton title="View this key" onClick={() => scrub(KotOR.keyViewTime(sequence, key.id))}><IconEye size={14} /></IconButton>
            </div>
            {lockedNote}
            <fieldset className="mclip-fields" disabled={cameraLocked}>
              <Section title="Timing">
                <div className="mgrid2">
                  <CommitNumber key={key.id} label="Time in shot" unit="s" step={0.1} min={0} max={at.shot.length} value={key.t} onCommit={(v) => editKey(key.id, { t: v })} />
                  <NumberField label="Roll" unit="°" step={1} value={key.roll ?? 0} onChange={(v) => editKey(key.id, { roll: v })} />
                </div>
                <div className="mfield-label mfield-label-block">Easing to next key</div>
                <EasePicker value={key.ease ?? 'linear'} onPick={(ease) => editKey(key.id, { ease })} />
              </Section>

              <Section title="Position" aside={<span className="mval">{aboveFloor(key.pos)}</span>}>
                <div className="mgrid3 is-first">
                  {(['X', 'Y', 'Z'] as const).map((axis, i) => (
                    <NumberField key={axis} label={axis === 'Z' ? 'Z (height)' : axis} unit="m" step={0.1} value={Math.round(key.pos[i] * 100) / 100}
                      onChange={(v) => { const pos = [...key.pos] as [number, number, number]; pos[i] = v; editKey(key.id, { pos }); }} />
                  ))}
                </div>
                <div className="mrow">
                  <button type="button" className="mbtn mbtn-ghost mbtn-sm mgrow" onClick={() => updateKeyFromView(key.id)}
                    title="Fly the camera to a new spot, then take its position and aim">
                    <IconCamera size={12} /> Update from view
                  </button>
                  <button type="button" className="mbtn mbtn-ghost mbtn-sm mgrow" disabled={busy} aria-haspopup="menu"
                    title="Take the view of one of the area’s own cameras"
                    onClick={(e) => { const at = e.currentTarget.getBoundingClientRect(); openMenu('Placed cameras', placedEntries((placed) => updateKeyFromView(key.id, placed)), at.left, at.bottom + 4); }}>
                    Placed camera
                  </button>
                </div>
              </Section>

              <Section title="Lens" aside={<span className="mval">{Math.round(key.fov ?? 55)}°</span>}>
                <input className="mrange" type="range" min={10} max={110} step={1} value={key.fov ?? 55} aria-label="Field of view"
                  onChange={(e) => editKey(key.id, { fov: Number(e.target.value) })} />
                <div className="mrange-scale"><span>Tele</span><span>Normal</span><span>Wide</span></div>
              </Section>

              <Section title="Aim">
                {at.shot.aim ? (
                  <p className="mnote">The shot stays on {at.shot.aim.tag} the whole way. <button type="button" className="mbtn mbtn-ghost mbtn-sm" onClick={() => setSelection(pick('shots', at.id))}>Show the shot</button></p>
                ) : (
                  <>
                    <Segmented size="sm" label="Aim" value={aims} onChange={(to) => { const next = to === 'object' ? { tag: 'pc' } : KotOR.settledLook(key, to, Director().resolveTag); if (next) editKey(key.id, { look: next }); else toast('That object is not here, so there is no direction to keep', 'error'); }} options={[
                      { id: 'quat', label: 'Fixed', hint: 'The way the camera was turned' },
                      { id: 'object', label: 'Object', hint: 'Follow someone or something' },
                      { id: 'point', label: 'Point', hint: 'A spot in the area' },
                    ]} />
                    {aims === 'object' && <AimFields aim={look as TagAim} onChange={(aim) => editKey(key.id, { look: aim })} />}
                    {aims === 'point' && (
                      <div className="mgrid3">
                        {(['X', 'Y', 'Z'] as const).map((axis, i) => (
                          <NumberField key={axis} label={axis} unit="m" step={0.1} value={look.point[i]}
                            onChange={(v) => { const point = [...look.point] as [number, number, number]; point[i] = v; editKey(key.id, { look: { point } }); }} />
                        ))}
                      </div>
                    )}
                  </>
                )}
              </Section>

              <FocusChoice focus={key.focus} from="the shot" onChange={(focus) => editKey(key.id, { focus })} />
            </fieldset>
            <div className="mrow">
              <button type="button" className="mbtn mbtn-danger mbtn-sm" title="Delete key (Delete)" disabled={cameraLocked} onClick={() => removeItems()}><IconTrash size={12} /> Delete</button>
            </div>
          </>
        );
      })()}

      {selectedClip && (
        <ClipEditor
          key={selectedClip.clip.id}
          clip={selectedClip.clip}
          track={selectedClip.track}
          trackName={titleOf(selectedClip.track)}
          sequence={sequence}
          edit={(mutate, field) => editClip(selectedClip.clip.id, mutate, field)}
          onView={() => { if (KotOR.isSpan(selectedClip.clip) && Director().canHold) showClip(selectedClip.clip.id); else scrub(selectedClip.clip.t); }}
          onRun={() => runClip(selectedClip.clip.id)}
          onFit={(to) => fitClip(selectedClip.clip.id, to)}
          onJson={() => setJson({ text: Director().exportJson() ?? '', error: null })}
          onDelete={() => removeItems()}
          typing={naming === selectedClip.clip.id}
          onTyping={() => setNaming(null)}
          compare={compare}
          onCompare={pickCompare}
          guides={prefs.safeMargins}
          onGuides={(on) => setPref('safeMargins', on)}
          onError={report}
          time={liveT}
          onDip={() => dipUnderVoices(selectedClip.clip.id)}
          playerSpot={() => Director().playerSpot()}
          cameraEcho={() => Director().cameraEcho(liveT)}
        />
      )}

      {pickedTrack && (
        <TrackEditor
          track={pickedTrack}
          name={titleOf(pickedTrack)}
          here={pickedTrack.kind !== 'actor' || !!Director().findObject(pickedTrack.tag)}
          naming={naming === pickedTrack.id}
          onNamed={() => setNaming(null)}
          onSet={(patch) => setTrack(pickedTrack.id, patch)}
          onName={(name) => nameTrack(pickedTrack, name)}
          onRecast={(tag) => recastActor(pickedTrack.id, tag)}
          onDelete={() => removeTrack(pickedTrack)}
        />
      )}
    </>
  );

  /** Nothing selected: the sequence itself. */
  const sequenceSettings = sequence ? (
    <>
      <div className="mkeyhead">
        <span className="mkeyhead-icon"><IconFilm size={12} /></span>
        <div>
          <div className="mkeyhead-title">Sequence settings</div>
          <div className="mkeyhead-sub">{filmedBy(sequence)} · {duration.toFixed(2)} s</div>
        </div>
      </div>
      {!shots.length && (
        <Section title="Start a shot">
          <ol className="msteps">
            <li>Press <strong>Fly</strong> (or <kbd>F8</kbd>) and frame the shot: <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> to move, hold right mouse to look.</li>
            <li>Press <strong>Shot</strong> (or <kbd>N</kbd>). It holds that view for {KotOR.NEW_SHOT_SECONDS} seconds.</li>
            <li>To make it move, fly to where it should end up and press <strong>Key</strong> (or <kbd>K</kbd>).</li>
            <li>Press <strong>Player</strong> (or <kbd>Esc</kbd>) to get your character back.</li>
          </ol>
        </Section>
      )}
      <Section title="Sequence">
        <label className="mfield mfield-wide">
          <span className="mfield-label">Name</span>
          <span className="mfield-box"><CommitInput value={sequence.name} label="Sequence name" onCommit={nameSequence} /></span>
        </label>
        <label className="mfield mfield-wide">
          <span className="mfield-label">Description</span>
          <span className="mfield-box"><textarea rows={3} value={sequence.description ?? ''} placeholder="What the shot shows"
            onChange={(e) => { const v = e.target.value; editSequence((t) => { if (v) t.description = v; else delete t.description; }, 'description'); }} /></span>
        </label>
        <div className="mrow mrow-between">
          <span className="mfield-label">Module <span className="mmono">{sequence.module ?? 'any'}</span></span>
          <button type="button" className="mbtn mbtn-ghost mbtn-sm" disabled={!currentModule || sequence.module === currentModule}
            onClick={() => editSequence((t) => { t.module = currentModule!; })}>Use current</button>
        </div>
      </Section>

      <Section title="Start mark" aside={sequence.mark && <span className="mval mmono">{sequence.mark.pos.map((n) => n.toFixed(1)).join(', ')}</span>}>
        <div className="mmap"><PathGlyph sequence={sequence} width={272} height={128} progress={duration ? liveT / duration : 0} /></div>
        <div className="mrow">
          <button type="button" className="mbtn mbtn-ghost mbtn-sm mgrow" onClick={() => guard(() => { Director().setMarkFromPlayer(); refresh(); toast('Mark set where the character stands', 'success'); })}>
            <IconPin size={12} /> Set mark here
          </button>
          <button type="button" className="mbtn mbtn-ghost mbtn-sm mgrow" disabled={!sequence.mark} onClick={() => { if (!Director().placeOnMark()) toast('No mark set', 'error'); }}>
            <IconTarget size={12} /> Put on mark
          </button>
        </div>
        {!sequence.mark && <p className="mnote">No mark: each take starts wherever the character stands.</p>}
      </Section>

      <Section title="Watermark" aside={<Switch label="" checked={!!watermark} onChange={setWatermark} />}>
        {watermark
          ? (
            <div className="mrow mrow-between">
              <span className="mfield-label">{KotOR.imageLabel(watermark.clip.image)}, {Math.round((watermark.clip.opacity ?? 1) * 100)}% opacity</span>
              <button type="button" className="mbtn mbtn-ghost mbtn-sm" onClick={editWatermark}>Change</button>
            </div>
          )
          : <p className="mnote">Turn this on to show the KotOR.js logo at the bottom right for the whole sequence.</p>}
        <div className="mswitches">
          <Switch label="Add to new sequences" checked={prefs.watermarkNew} onChange={(v) => setPref('watermarkNew', v)} />
        </div>
      </Section>

      <Section title="Focus" aside={
        <Switch label="" checked={!!sequence.focus} onChange={(on) => editSequence((t) => { if (on) t.focus = { tag: 'pc' }; else delete t.focus; })} />
      }>
        {sequence.focus
          ? <FocusEditor focus={sequence.focus} tagList={TAG_LIST_ID} onChange={(focus, field) => editSequence((t) => { t.focus = focus; }, `focus:${field}`)} />
          : <p className="mnote">Everything is sharp. Turn this on to keep one thing sharp and soften the rest.</p>}
        <div className="mswitches">
          <Switch label="Show while editing" hint="Previews and takes always show it" checked={prefs.showFocus} onChange={(v) => setPref('showFocus', v)} />
        </div>
        <p className="mnote">A shot or a key can have its own focus, to pull it during the take.</p>
      </Section>

      <Section title="Filter">
        <FilterEditor filter={sequence.filter} onChange={(filter, field) => editSequence((t) => { if (filter) t.filter = filter; else delete t.filter; }, `filter:${field}`)}
          compare={compare} onCompare={pickCompare} onError={report} />
        <div className="mswitches">
          <Switch label="Show while editing" hint="Previews always show it" checked={prefs.showFilter} onChange={(v) => setPref('showFilter', v)} />
          <Switch label="Record clean" hint="Leave the filter out of takes" checked={!!options.recordClean}
            onChange={(v) => editSequence((t) => { t.options = { ...(t.options ?? {}), recordClean: v }; })} />
        </div>
        <p className="mnote">Filters go under the overlays and the HUD. Add a Filter clip to change it during the take.</p>
      </Section>

      <Section title="Room echo">
        <EchoFields optional echo={sequence.echo} cameraEcho={() => Director().cameraEcho(liveT)}
          onChange={(echo, field) => editSequence((t) => { if (echo) t.echo = echo; else delete t.echo; }, `echo:${field}`)} />
        <p className="mnote">The game&rsquo;s own is that of the room your character is in, wherever the camera goes. Add a Room echo clip to a sound track to change it during the take.</p>
      </Section>

      <Section title="Graphics for takes" aside={
        <Switch label="" checked={graphicsOn} onChange={(on) => editSequence((t) => { if (on) t.graphics = { ...KotOR.ALL_ENHANCED }; else delete t.graphics; })} />
      }>
        <p className="mnote">{graphicsOn ? 'Turned on for this sequence’s previews and takes, then put back.' : 'Takes use the player’s own graphics settings.'}</p>
        {graphicsOn && (
          <div className="mtoggles">
            {GRAPHICS.map((g) => {
              const on = (graphics[g.id] ?? 0) > 0;
              return (
                <button key={g.id} type="button" className={`mtoggle${on ? ' is-on' : ''}`}
                  onClick={() => editSequence((t) => {
                    const next = { ...(t.graphics ?? {}) };
                    next[g.id] = on ? 0 : (KotOR.ALL_ENHANCED[g.id] ?? 1);
                    t.graphics = next;
                  })}>
                  <span className="mtoggle-led" />{g.label}
                </button>
              );
            })}
          </div>
        )}
      </Section>
    </>
  ) : (
    <div className="mhint">
      <div className="mhint-art"><IconFilm size={22} /></div>
      <div className="mhint-title">No sequence open</div>
      <p>Pick a preset from the library, open a saved sequence, or start a new one.</p>
      <button type="button" className="mbtn mbtn-primary" onClick={() => { Director().create('Untitled'); refresh(); }}><IconPlus size={13} /> New sequence</button>
    </div>
  );

  const captureSettings = (
    <>
        <Segmented value={mode} onChange={setMode} options={[
          { id: 'builtin', label: 'Built-in WebM', hint: 'Record the game canvas in the browser' },
          { id: 'external', label: 'OBS / external', hint: 'Countdown and camera only; record with OBS' },
        ]} />
        <p className="mnote">{mode === 'builtin'
          ? 'Records the game canvas only: the studio and countdown never appear in the video.'
          : 'Runs the countdown and the camera. Start OBS during the countdown and trim the head.'}</p>
        <div className="mgrid3">
          <NumberField label="Countdown" unit="s" min={0} max={30} value={countdownSeconds} onChange={(v) => editSequence((t) => { t.options = { ...(t.options ?? {}), countdown: v }; })} disabled={!sequence} />
          <NumberField label="Frame rate" unit="fps" min={1} max={240} value={options.fps ?? 60} onChange={(v) => editSequence((t) => { t.options = { ...(t.options ?? {}), fps: v }; })} disabled={!sequence || mode !== 'builtin'} />
          <NumberField label="Tail" unit="s" min={0} step={0.5} value={options.tail ?? 0.5} onChange={(v) => editSequence((t) => { t.options = { ...(t.options ?? {}), tail: v }; })} disabled={!sequence} />
        </div>
        <span className="mfield-label mfield-label-block">Resolution</span>
        <Segmented size="sm" value={resolutionId(options.resolution)} options={RESOLUTIONS.map(({ id, label, hint }) => ({ id, label, hint }))}
          onChange={(id) => editSequence((t) => {
            // Custom starts from the size in use, so the fields have something to edit.
            const size = id === 'custom' ? (t.options?.resolution ?? [1920, 1080]) : RESOLUTIONS.find((r) => r.id === id)?.size ?? null;
            t.options = { ...(t.options ?? {}), resolution: size ? [size[0], size[1]] : null };
          })} />
        {options.resolution && (
          <div className="mgrid2 mgrid-top">
            <NumberField label="Width" unit="px" min={16} max={MAX_SIDE} value={options.resolution[0]} disabled={!sequence}
              onChange={(v) => editSequence((t) => { const r = t.options?.resolution ?? [1920, 1080]; t.options = { ...(t.options ?? {}), resolution: [clampSide(v), r[1]] }; })} />
            <NumberField label="Height" unit="px" min={16} max={MAX_SIDE} value={options.resolution[1]} disabled={!sequence}
              onChange={(v) => editSequence((t) => { const r = t.options?.resolution ?? [1920, 1080]; t.options = { ...(t.options ?? {}), resolution: [r[0], clampSide(v)] }; })} />
          </div>
        )}
        <p className="mnote">{options.resolution
          ? `Previews and takes render at ${options.resolution[0]} × ${options.resolution[1]}, fitted into the window with black bars.`
          : 'Previews and takes render at the size of the game window.'}</p>
        <div className="mswitches">
          <Switch label="Hide HUD" hint="Clean frames" checked={options.hideHud ?? true} disabled={!sequence}
            onChange={(v) => editSequence((t) => { t.options = { ...(t.options ?? {}), hideHud: v }; })} />
          <Switch label="Game audio" hint={options.frameStep ? 'Saved beside the video as a WAV' : 'Mixed into the WebM'} checked={audio} disabled={mode !== 'builtin'} onChange={setAudio} />
          <Switch label="Frame by frame" hint="Smooth at any size; slower" checked={!!options.frameStep} disabled={!sequence || mode !== 'builtin'}
            onChange={(v) => editSequence((t) => { t.options = { ...(t.options ?? {}), frameStep: v }; })} />
        </div>
        {options.frameStep && mode === 'builtin' && (
          <p className="mnote">The game steps exactly one frame at a time while recording, however long each takes to draw, and saves an IVF video (open it in VLC or convert it with ffmpeg).{audio ? " The game's sound is rendered in step and saved beside it as a WAV that starts on the first frame." : ' Game audio is off, so the take is silent.'}</p>
        )}
    </>
  );

  const somethingSelected = !!(many || selectedShot || selectedTransition || selectedKey || selectedClip || pickedTrack);
  const inspector = prefs.inspector && (
    <aside className="mpane minspector" onKeyDown={stopKeys} onKeyUp={stopKeys}>
      <header className="mpane-head">
        <span className="mpane-title"><IconSliders size={14} /> Inspector</span>
        {somethingSelected && (
          <button type="button" className="mbtn mbtn-ghost mbtn-sm" title="Deselect, and show the sequence's own settings" onClick={() => setSelection(NOTHING)}>Sequence settings</button>
        )}
      </header>
      <div className="mpane-body">{somethingSelected ? selected : sequenceSettings}</div>
    </aside>
  );

  const capture = capturing && (
    <aside className="mpane mcapture" role="dialog" aria-label="Capture settings" onKeyDown={stopKeys} onKeyUp={stopKeys}>
      <header className="mpane-head">
        <span className="mpane-title"><IconRecord size={12} /> Capture settings</span>
        <IconButton title="Close (Esc)" onClick={() => setCapturing(false)}><IconClose size={14} /></IconButton>
      </header>
      <div className="mpane-body">{captureSettings}</div>
    </aside>
  );

  // --- dock -------------------------------------------------------------------

  const dockHeight = clampDock(prefs.dock);
  const canPlay = playable(sequence);

  const dock = (
    <div className="mdock" onKeyDown={stopKeys} onKeyUp={stopKeys}>
      <div className="mdock-size" role="separator" aria-orientation="horizontal" aria-label="Timeline height" aria-valuenow={dockHeight} tabIndex={0}
        title="Drag to resize the timeline"
        onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); } }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) setPref('dock', clampDock(window.innerHeight - 12 - e.clientY)); }}
        onKeyDown={(e) => {
          const step = e.key === 'ArrowUp' ? 20 : e.key === 'ArrowDown' ? -20 : 0;
          if (step) { e.preventDefault(); setPref('dock', clampDock(dockHeight + step)); }
        }} />
      <div className="mtransport">
        <div className="mtransport-left">
          <IconButton title={prefs.library ? 'Hide library' : 'Show library'} active={prefs.library} onClick={() => setPref('library', !prefs.library)}>
            <IconLibrary size={15} />
          </IconButton>
          <div className="mseqname">
            {sequence && namingSequence ? (
              <CommitInput className="mseqname-input" value={sequence.name} label="Sequence name" autoFocus onCommit={nameSequence}
                onCancel={() => { setNamingSequence(false); saveAfterName.current = false; }} />
            ) : sequence ? (
              <button type="button" className="mseqname-label" title="Rename the sequence" onClick={() => setNamingSequence(true)}>
                {sequence.name}<IconRename size={12} />
              </button>
            ) : <span className="mseqname-label">No sequence</span>}
            <span className={`mstate is-${state} is-cam-${status.cameraMode}`}>{stateLabel}</span>
          </div>
          <IconButton title="Save sequence" onClick={save} disabled={!sequence}><IconSave size={14} /></IconButton>
          <IconButton title="Undo (Ctrl+Z)" onClick={undo} disabled={!status.canUndo || busy}><IconUndo size={14} /></IconButton>
          <IconButton title="Redo (Ctrl+Y)" onClick={redo} disabled={!status.canRedo || busy}><IconRedo size={14} /></IconButton>
        </div>

        <div className="mtransport-center">
          <IconButton title="Go to start" onClick={() => scrub(0)} disabled={!sequence}><IconToStart /></IconButton>
          <IconButton title="Previous key ([)" onClick={() => jumpKey(-1)} disabled={!shownKeys.length}><IconPrevKey /></IconButton>
          <button type="button" className={`mplay${previewing ? ' is-playing' : ''}`} onClick={togglePreview} disabled={!canPlay}
            title={previewing ? 'Stop preview (Shift+F9)' : 'Preview from the playhead (Shift+F9)'}>
            {previewing ? <IconStop size={15} /> : <IconPlay size={15} />}
          </button>
          <IconButton title="Next key (])" onClick={() => jumpKey(1)} disabled={!shownKeys.length}><IconNextKey /></IconButton>
          <IconButton title="Go to end" onClick={() => scrub(duration)} disabled={!duration}><IconToEnd /></IconButton>
          <div className="mtimecode">
            <span className="mtimecode-now">{timecode(liveT, true)}</span>
            <span className="mtimecode-total">{timecode(duration, true)}</span>
          </div>
          <Segmented size="sm" label="Camera" className="mcammode" value={status.cameraMode} onChange={setCameraMode}
            options={CAMERA_MODES.map((m) => ({ ...m, disabled: busy || (m.id === 'sequence' && !Director().canHold) }))} />
        </div>

        <div className="mtransport-right">
          <button type="button" className="mbtn mbtn-ghost" onClick={() => addShot()} disabled={busy} title="Add a shot of the current view, after the picked shot or at the end (N)">
            <IconFilm size={12} /> Shot
          </button>
          <button type="button" className="mbtn mbtn-ghost" onClick={() => addKey()} disabled={busy} title="Add a key from the current view (K)">
            <IconKeyframe size={11} /> Key
          </button>
          <button type="button" className="mbtn mbtn-ghost" aria-haspopup="menu" disabled={busy} title="Add a shot, key, clip or track"
            onClick={(e) => {
              const at = e.currentTarget.getBoundingClientRect();
              openMenu('Add', [...addEntries(liveT), 'line', { label: 'Camera options', items: keyOptions }], at.left, at.top - 6, true);
            }}>
            <IconPlus size={12} /> Add
          </button>
          <button type="button" className="mrec" onClick={record} disabled={!canPlay || previewing}
            title={`${mode === 'builtin' ? 'Record' : 'Start take for OBS'}${range ? ' from the in point to the out point' : ''} (F9)`}>
            <IconRecord size={12} />
            <span>{mode === 'builtin' ? 'Record' : 'Take'}</span>
            <em>{countdownSeconds}s</em>
          </button>
          <IconButton title="Capture settings: size, frame rate, countdown, sound" className="mcapture-open" active={capturing} disabled={busy} onClick={() => setCapturing((v) => !v)}>
            <IconGear size={15} />
          </IconButton>
          <IconButton title={prefs.map ? 'Hide map' : 'Show map of the camera path'} active={prefs.map} onClick={() => setPref('map', !prefs.map)}>
            <IconMap size={15} />
          </IconButton>
          <IconButton title={prefs.inspector ? 'Hide inspector' : 'Show inspector'} active={prefs.inspector} onClick={() => setPref('inspector', !prefs.inspector)}>
            <IconSliders size={15} />
          </IconButton>
          <IconButton title="Close studio (Ctrl+Shift+M)" onClick={() => setOpen(false)}><IconClose size={14} /></IconButton>
        </div>
      </div>

      <Timeline
        sequence={sequence}
        time={liveT}
        duration={duration}
        selection={selection}
        locked={previewing}
        names={sceneTags}
        onSelect={setSelection}
        onScrub={scrub}
        onEdit={dragEdit}
        range={range}
        snapping={prefs.snapping}
        onSnapping={(on) => setPref('snapping', on)}
        onAddTrack={(x, y) => openMenu('New track', trackKinds, x, y)}
        onMenu={timelineMenu}
        onFiles={(files, t, on) => { void dropSounds(files, t, on); }}
      />

      <div className="mstatusbar">
        <span><kbd>F9</kbd> Record</span>
        <span><kbd>Shift</kbd><kbd>F9</kbd> Preview</span>
        {status.cameraMode === 'fly' && state === 'idle'
          ? <span><kbd>Esc</kbd> Player camera</span>
          : <span><kbd>Esc</kbd> Stop</span>}
        <span><kbd>F8</kbd> Fly camera</span>
        <span><kbd>N</kbd> New shot</span>
        <span><kbd>K</kbd> Add key</span>
        <span><kbd>[</kbd><kbd>]</kbd> Prev / next key</span>
        <span><kbd>I</kbd><kbd>O</kbd> In / out point</span>
        <span><kbd>Right-click</kbd> Actions</span>
        <span><kbd>Ctrl</kbd><kbd>Z</kbd> Undo</span>
        <span className="mgrow" />
        {currentModule && <span className="mmono">{currentModule}</span>}
        {range && <span className="mbadge is-accent" title="Previews and takes play only from the in point to the out point (Ctrl+Shift+X clears them)">In to out {(range.end - range.start).toFixed(1)} s</span>}
        {graphicsOn && <span className="mbadge is-accent">Enhanced graphics</span>}
        <span><kbd>Ctrl</kbd><kbd>Shift</kbd><kbd>M</kbd> Hide</span>
      </div>
    </div>
  );

  const flyCard = status.cameraMode === 'fly' && !busy && (
    <div className={`mflyhelp${prefs.flyHelp ? '' : ' is-collapsed'}`} onKeyDown={stopKeys} onKeyUp={stopKeys}>
      <button type="button" className="mflyhelp-head" aria-expanded={prefs.flyHelp} onClick={() => { setPref('flyHelp', !prefs.flyHelp); blurUi(); }}>
        <IconCamera size={13} />
        <span className="mflyhelp-title">Fly camera</span>
        <span className="mflyhelp-speed" title="Flying speed in metres a second; the mouse wheel changes it">
          {flySpeed < 10 ? flySpeed.toFixed(1) : Math.round(flySpeed)} m/s
        </span>
        <span className="mflyhelp-toggle">{prefs.flyHelp ? 'Hide controls' : 'Controls'}</span>
      </button>
      {prefs.flyHelp && (
        <dl className="mflyhelp-list">
          {FLY_CONTROLS.map((c) => (
            <React.Fragment key={c.action}>
              <dt>{c.keys.map((k) => <kbd key={k}>{k}</kbd>)}</dt>
              <dd>{c.action}</dd>
            </React.Fragment>
          ))}
        </dl>
      )}
    </div>
  );

  const mapCard = prefs.map && (
    <div className={`mmap${prefs.mapLarge ? ' is-large' : ''}`} onKeyDown={stopKeys} onKeyUp={stopKeys}>
      <header className="mmap-head">
        <IconMap size={13} />
        <span className="mmap-title">Map</span>
        <span className="mmap-legend">
          <i className="is-path" />Path <i className="is-head" />Playhead
          {status.cameraMode !== 'sequence' && <><i className="is-view" />View</>}
        </span>
        <IconButton title={prefs.mapLarge ? 'Smaller' : 'Larger'} active={prefs.mapLarge} onClick={() => setPref('mapLarge', !prefs.mapLarge)}>
          <IconExpand size={12} />
        </IconButton>
        <IconButton title="Hide map" onClick={() => setPref('map', false)}><IconClose size={11} /></IconButton>
      </header>
      <div className="mmap-body">
        <PathMap
          sequence={sequence}
          revision={tick}
          time={liveT}
          picked={onlyOne(selection, 'keys')}
          holding={state !== 'idle'}
          onSelectKey={selectKeyOnMap}
          onMoveKey={moveKeyOnMap}
          onTurnKey={turnKeyOnMap}
          onRaiseKey={raiseKeyOnMap}
          onPickCamera={placedOnMap}
          disabled={busy || cameraLocked}
        />
        {!shownKeys.length && <p className="mmap-empty">Add a shot to see the camera path</p>}
      </div>
      <footer className="mmap-foot">Drag keys to move them, and on the right to raise them</footer>
    </div>
  );

  return (
    <>
      {countdownOverlay}
      <div className={`mstudio${previewing ? ' is-previewing' : ''}${prefs.library ? ' has-library' : ''}${prefs.inspector ? ' has-inspector' : ''}`}
        style={{ '--dock-h': `${dockHeight}px` } as React.CSSProperties}>
        {comparing && <CompareView split={comparing === 'split'} onDone={() => setCompare('after')} />}
        {library}
        {inspector}
        {flyCard}
        {mapCard}
        {dock}
        {capture}
        {menu && <Menu key={menu.id} menu={menu} onClose={() => setMenu(null)} onPoint={(item) => Director().peek(item?.view ?? null)} />}
        <TagList tags={sceneTags} sequence={sequence} />
      </div>
      {toastStack}
      {json && (
        <div className="mmodal-backdrop" onKeyDown={stopKeys} onKeyUp={stopKeys} onClick={(e) => { if (e.target === e.currentTarget) setJson(null); }}>
          <div className="mmodal" role="dialog" aria-label="Sequence JSON">
            <header className="mpane-head">
              <span className="mpane-title"><IconCode size={14} /> Sequence JSON</span>
              <IconButton title="Close" onClick={() => setJson(null)}><IconClose size={14} /></IconButton>
            </header>
            <textarea className="mmodal-code" value={json.text} spellCheck={false} onChange={(e) => setJson({ text: e.target.value, error: null })} />
            {json.error && <pre className="mmodal-error">{json.error}</pre>}
            <footer className="mmodal-foot">
              <span className="mnote">Format: docs/machinima.md</span>
              <span className="mgrow" />
              <button type="button" className="mbtn mbtn-ghost" onClick={() => setJson(null)}>Cancel</button>
              <button type="button" className="mbtn mbtn-primary" onClick={applyJson}>Apply</button>
            </footer>
          </div>
        </div>
      )}
    </>
  );
};

const countOf = (n: number, what: string): string => `${n} ${what}${n === 1 ? '' : 's'}`;
const shotCount = (n: number): string => countOf(n, 'shot');

/** Its shots, or that the game films all of them. */
const filmedBy = (sequence: MachinimaSequence): string => {
  const shots = KotOR.shotRanges(sequence);
  return shots.length && shots.every(({ shot }) => KotOR.isGameShot(shot)) ? 'Game camera' : shotCount(shots.length);
};

const tally = (items: SequenceItems) => ({ shots: items.shots.length, keys: items.keys.length, clips: items.clips.length });

/** How many of each, as in "2 keys and 3 clips". */
const describe = (n: { shots: number; keys: number; clips: number }): string => {
  const parts = [n.shots && countOf(n.shots, 'shot'), n.keys && countOf(n.keys, 'key'), n.clips && countOf(n.clips, 'clip')].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : String(parts[0] ?? '');
};

/** The value they all have, or null when they differ. */
const agreed = (eases: Array<EaseName | null>): EaseName | null => (eases.every((e) => e === eases[0]) ? eases[0] : null);

/** Who a shot or key is aimed at, and how far above them. */
const AimFields: React.FC<{ aim: TagAim; onChange: (aim: TagAim, field: string) => void }> = ({ aim, onChange }) => (
  <>
    <TextField label="Look at" value={aim.tag} placeholder="pc" list={TAG_LIST_ID} mono onChange={(tag) => onChange({ ...aim, tag }, 'tag')} />
    <OptionalNumber label="Raise aim" unit="m" placeholder="0" step={0.1} value={aim.offset?.[2] || undefined}
      onChange={(v) => onChange(v || aim.offset?.[0] || aim.offset?.[1] ? { ...aim, offset: [aim.offset?.[0] ?? 0, aim.offset?.[1] ?? 0, v ?? 0] } : { tag: aim.tag }, 'offset')} />
  </>
);

/** Pick how a move eases; none is on when `value` is null (the keys differ). */
const EasePicker: React.FC<{ value: EaseName | null; onPick: (ease: EaseName) => void }> = ({ value, onPick }) => (
  <div className="mease">
    {EASES.map((e) => (
      <button key={e.id} type="button" title={e.hint} aria-pressed={value === e.id} className={`mease-opt ease-${e.id}${value === e.id ? ' is-on' : ''}`} onClick={() => onPick(e.id)}>
        <EaseCurve ease={e.id} />
        <span>{e.label}</span>
      </button>
    ))}
  </div>
);

/** A tiny plot of an easing curve, for the easing picker. */
const EaseCurve: React.FC<{ ease: NonNullable<CameraKey['ease']> }> = ({ ease }) => {
  const f = (u: number): number => {
    switch (ease) {
      case 'in': return u * u * u;
      case 'out': return 1 - Math.pow(1 - u, 3);
      case 'inOut': return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      case 'smooth': return u * u * u * (u * (u * 6 - 15) + 10);
      case 'hold': return u < 1 ? 0 : 1;
      default: return u;
    }
  };
  const pts: string[] = [];
  for (let i = 0; i <= 16; i++) { const u = i / 16; pts.push(`${2 + u * 24},${22 - f(u) * 18}`); }
  if (ease === 'hold') pts.splice(0, pts.length, '2,22', '26,22', '26,4');
  return (
    <svg width="28" height="24" viewBox="0 0 28 24" aria-hidden="true">
      <polyline points={pts.join(' ')} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
};

