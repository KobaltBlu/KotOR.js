import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as KotOR from "@apps/game/KotOR";
import type {
  CameraKey, CaptureMode, CueLane, CueLaneKind, DirectorCameraMode, DirectorStatus, EaseName, GraphicsName, MachinimaCue, MachinimaCueType, MachinimaPreset, MachinimaTake, MachinimaTrack, TrackClip, TrackItems,
} from "@apps/game/KotOR";
import { Timeline, laneTitle, pickedItems, selectItems, shotTitle, timecode, type MenuTarget, type Selection } from "./Timeline";
import { Menu, type MenuEntry, type OpenMenu } from "./Menu";
import { PathGlyph } from "./PathGlyph";
import { PathMap } from "./PathMap";
import { CommitInput, CommitNumber, IconButton, NumberField, Section, Segmented, Switch } from "./controls";
import { FilterEditor } from "./FilterEditor";
import { FocusEditor } from "./FocusEditor";
import { CueEditor, LaneEditor, TAG_LIST_ID, TagList } from "./CueEditor";
import {
  IconCamera, IconClose, IconCode, IconCopy, IconDownload, IconEye, IconFilm, IconGear, IconKeyframe, IconLibrary, IconMap, IconExpand,
  IconNextKey, IconPin, IconPlay, IconPlus, IconPrevKey, IconRecord, IconRedo, IconRename, IconSave, IconSliders,
  IconStop, IconTarget, IconToEnd, IconToStart, IconTrash, IconTravel, IconUndo, IconUpload,
} from "./icons";
import "./machinima.scss";

/**
 * Machinima studio: a library of presets, saved tracks and takes (left), an
 * inspector for whatever is selected, or the track when nothing is (right),
 * and a transport bar with the timeline (bottom), around the game view. New
 * shots, keys, cues and actors come from the Add menu or a right click on the
 * timeline; how takes are captured is set beside Record.
 *
 * A developer tool, so plain HTML rather than game GUI; none of it is in a
 * built-in recording, which reads the game canvas only.
 *
 * Ctrl+Shift+M shows / hides it (or open the game with ?machinima=1).
 * While it is open: F9 records, Shift+F9 previews, Esc stops (or, with
 * nothing running, takes the camera back from the fly camera). N adds a shot
 * and K a key, Delete removes what is selected, Ctrl+D duplicates the selected
 * shot or cue, Ctrl+K splits the shot at the playhead, [ and ] step between
 * keys, and Ctrl+Z / Ctrl+Y undo and redo track edits (outside text fields).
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
  /** Show the track's filter in the game view while editing, not only in previews and takes. */
  showFilter: boolean;
  showFocus: boolean;
  /** Drags on the timeline snap to what is near. */
  snapping: boolean;
}
const DEFAULT_PREFS: StudioPrefs = {
  library: true, inspector: true, libraryTab: 'presets', afterKey: 'fly', flyHelp: true, flySpeed: null, map: true, mapLarge: false, dock: 300, showFilter: true, showFocus: true, snapping: true,
};

const DOCK_MIN = 210;
/** The dock leaves at least this much of the window to the panes above it. */
const clampDock = (h: number) => Math.round(Math.max(DOCK_MIN, Math.min(window.innerHeight - 260, h)));

const CAMERA_MODES: Array<{ id: DirectorCameraMode; label: string; hint: string }> = [
  { id: 'player', label: 'Player', hint: 'The game\'s own camera, following your character (Esc from the fly camera)' },
  { id: 'fly', label: 'Fly', hint: 'Fly the camera freely to frame a shot (F8)' },
  { id: 'track', label: 'Track', hint: 'Hold the camera on the track at the playhead' },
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

function aimLabel(key: CameraKey): { kind: string; detail: string } {
  const look = key.look as Record<string, any>;
  if ('tag' in look) return { kind: look.tag === 'pc' || look.tag === 'player' ? 'Character' : 'Object', detail: String(look.tag) };
  if ('point' in look) return { kind: 'Point', detail: (look.point as number[]).map((n) => n.toFixed(1)).join(', ') };
  return { kind: 'Fixed', detail: 'rotation from view' };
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
/** Largest output side (the track validator's limit). */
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
  const [selection, setSelection] = useState<Selection>(null);
  const [travelling, setTravelling] = useState<string | null>(null);
  const [liveT, setLiveT] = useState(0);
  const [flySpeed, setFlySpeed] = useState(() => Director().flySpeed);
  /** The transport bar's track name is being edited. */
  const [namingTrack, setNamingTrack] = useState(false);
  /** The saved track being renamed in the library. */
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The capture settings beside Record are open. */
  const [capturing, setCapturing] = useState(false);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const menuId = useRef(0);
  /** What is to be named in the inspector: a lane's id, or `shot:` and its number. */
  const [naming, setNaming] = useState<string | null>(null);
  const toastId = useRef(0);
  /** What was cut or copied last; it stays when another track is opened. */
  const [clip, setClip] = useState<TrackClip | null>(null);

  const track: MachinimaTrack | null = Director().track;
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
  const stateLabel = state === 'scrub' ? 'Holding track'
    : state !== 'idle' ? state
    : status.cameraMode === 'fly' ? 'Fly camera' : 'Player camera';

  // The director reports ten times a second; follow it every frame while the camera moves.
  useEffect(() => {
    if (!busy) { setLiveT(status.t); return; }
    let raf = 0;
    const tick = () => { setLiveT(Director().t); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [busy, status.t]);

  // Selection follows the track: drop it when the key or cue is gone.
  const keys = track?.cameraKeys ?? [];
  const cues = track?.cues ?? [];
  const lanes = KotOR.cueLanes(cues, track);
  const shots = KotOR.shotRanges(track);
  const shownKeys = KotOR.shownKeys(track);
  const keyNumber = (index: number) => KotOR.shownKeys(Director().track).indexOf(index) + 1;
  /** The part that previews and takes play, or null for all of it. */
  const range = KotOR.trackRange(track);
  /** Nothing goes past the end of the take, once it has one. */
  const takeEnd = keys.length || track?.duration ? duration : Infinity;
  useEffect(() => {
    if (!selection) return;
    if (selection.kind === 'key' && !keys[selection.index]) setSelection(null);
    if (selection.kind === 'cue' && !cues[selection.index]) setSelection(null);
    if (selection.kind === 'shot' && !shots[selection.index]) setSelection(null);
    if (selection.kind === 'many' && !(selection.items.keys.every((i) => keys[i]) && selection.items.cues.every((i) => cues[i]) && selection.items.shots.every((i) => shots[i]))) setSelection(null);
    if (selection.kind === 'lane' && !lanes.some((l) => l.id === selection.id)) setSelection(null);
  });
  // A different track drops the selection; the first key making a new track keeps it.
  const lastTrackName = useRef(status.trackName);
  useEffect(() => {
    if (lastTrackName.current !== null) setSelection(null);
    lastTrackName.current = status.trackName;
  }, [status.trackName]);

  // The filter shows while the studio is open, and only in previews and takes once it is closed.
  const filterShown = open && prefs.showFilter;
  useEffect(() => { Director().liveFilter = filterShown; return () => { Director().liveFilter = false; }; }, [filterShown]);

  const focusShown = open && prefs.showFocus;
  useEffect(() => { Director().liveFocus = focusShown; return () => { Director().liveFocus = false; }; }, [focusShown]);

  // --- actions ----------------------------------------------------------------

  const guard = (fn: () => void) => { try { fn(); } catch (error) { report(error); } };
  const blurUi = () => (document.activeElement as HTMLElement | null)?.blur?.();

  // A game-camera track plays with no keys: the game films it.
  const playable = (t: any): boolean => !!t && (t.cameraKeys.length > 0 || t.camera === 'game');
  const record = useCallback(() => {
    if (!playable(Director().track)) { toast('Add a shot or load a preset first', 'error'); return; }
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
    if (!playable(Director().track)) return;
    const at = Director().t;
    const part = KotOR.trackRange(Director().track) ?? { start: 0, end: Director().status().duration };
    const from = at >= part.start && at < part.end - 0.05 ? at : part.start;
    guard(() => { blurUi(); Director().preview({ from }).catch(report); });
  }, [report]);

  const togglePreview = useCallback(() => {
    if (Director().state === 'preview') Director().stop(); else preview();
  }, [preview]);

  /** Move the playhead, holding the camera there when the track places it. */
  const scrub = useCallback((t: number) => guard(() => Director().seek(t)), []);

  const jumpKey = (dir: -1 | 1) => {
    // In the order they are seen; two keys on a cut are two stops, one each side of it.
    const stops = shownKeys;
    if (!stops.length) return;
    const at = selection?.kind === 'key' ? stops.indexOf(selection.index) : -1;
    const t = liveT;
    const near = (index: number) => KotOR.keyViewTime(track!, index);
    let to = at >= 0 && Math.abs(near(stops[at]) - t) < 1e-3 ? at + dir
      : dir > 0 ? stops.findIndex((s) => near(s) > t + 1e-4) : stops.filter((s) => near(s) < t - 1e-4).length - 1;
    if (to < 0) to = dir > 0 ? stops.length - 1 : 0;
    const stop = stops[Math.min(stops.length - 1, to)];
    setSelection({ kind: 'key', index: stop });
    scrub(near(stop));
  };

  /** Edits sharing a `group` (a drag, a slider, typing) undo as one step. */
  const editTrack = (mutate: (t: MachinimaTrack) => void, group?: string) => { guard(() => { Director().edit(mutate, group); refresh(); }); };

  const editKey = (index: number, patch: Partial<CameraKey>) => {
    editTrack((t) => {
      const key = t.cameraKeys[index];
      Object.assign(key, patch);
      if (patch.t !== undefined) {
        // It stays in its shot; the shot's own length is set on the shot.
        const shot = KotOR.shotRanges(t)[key.shot ?? 0];
        key.t = Math.max(shot.start, Math.min(shot.end, patch.t));
        KotOR.fitShots(t);
        setSelection({ kind: 'key', index: t.cameraKeys.indexOf(key) });
      }
    }, `key:${index}:${Object.keys(patch).join(',')}`);
  };

  /** The track as it was when a drag on the timeline began. */
  const dragFrom = useRef<{ id: number; track: string } | null>(null);
  /**
   * An edit from a drag, which undoes as one step however long it takes. Each
   * is made on the track as the drag found it, so dragging back puts back
   * what was pushed aside on the way.
   */
  const dragEdit = (drag: number, mutate: (t: MachinimaTrack) => void) => guard(() => {
    if (dragFrom.current?.id !== drag) dragFrom.current = { id: drag, track: JSON.stringify(Director().track) };
    const from = dragFrom.current.track;
    Director().edit((t) => {
      for (const field of Object.keys(t) as Array<keyof MachinimaTrack>) delete t[field];
      Object.assign(t, JSON.parse(from));
      mutate(t);
    }, `drag:${drag}`, true);
    refresh();
  });

  const retime = (index: number, t: number, drag: number) => dragEdit(drag, (tr) => { tr.cameraKeys[index].t = t; });

  /** A cue dragged along the timeline. Returns its index afterwards (it may pass other cues). */
  const retimeCue = (index: number, t: number, drag: number): number => {
    let at = index;
    guard(() => { Director().edit((tr) => { if (tr.cues) at = KotOR.retimeCue(tr.cues, index, t); }, `drag:${drag}`, true); refresh(); });
    setSelection({ kind: 'cue', index: at });
    return at;
  };

  const removeKey = (index: number) => {
    let shotWent = false;
    const number = keyNumber(index);
    editTrack((t) => { shotWent = KotOR.removeKey(t, index); });
    setSelection(null);
    toast(shotWent ? 'That was the shot\u2019s only key, so the shot is deleted too (Ctrl+Z to undo)' : `Key ${number} deleted (Ctrl+Z to undo)`);
  };

  const setShotLength = (index: number, seconds: number) => editTrack((t) => KotOR.setShotLength(t, index, seconds), `shot-length:${index}`);
  const dragShotLength = (index: number, seconds: number, drag: number, cameraOnly: boolean) => dragEdit(drag, (t) => KotOR.setShotLength(t, index, seconds, !cameraOnly));
  const dragCueLength = (index: number, seconds: number, drag: number) => dragEdit(drag, (t) => {
    const cue = t.cues![index];
    KotOR.setCueLength(cue, seconds, cue.type === 'anim' ? Director().animCueSeconds({ ...cue, duration: undefined }) : undefined);
  });
  const trimShotStart = (index: number, by: number, cameraOnly = false) => {
    editTrack((t) => KotOR.trimShotStart(t, index, by, !cameraOnly));
    scrub(shots[index].start);
  };
  /** Put shots together after `to` of the others. */
  const moveShots = (moved: number[], to: number, cameraOnly = false) => {
    let after = moved;
    editTrack((t) => { after = KotOR.moveShots(t, moved, to, !cameraOnly); });
    setSelection(selectItems({ shots: after, keys: [], cues: [] }));
    scrub(KotOR.shotRanges(Director().track)[after[0]].start);
  };
  const moveShot = (index: number, to: number) => moveShots([index], to);

  /** Keys and cues dragged together. Returns where they are in the lists afterwards. */
  const moveItems = (items: TrackItems, by: number, drag: number): TrackItems => {
    let after = items;
    dragEdit(drag, (t) => { after = KotOR.moveItems(t, items, by); });
    setSelection(selectItems(after));
    return after;
  };

  const dragRange = (point: 'in' | 'out', at: number, drag: number) => dragEdit(drag, (t) => KotOR.setRangePoint(t, point, at));
  /** Set the in or out point; what plays needs some length. */
  const setRange = (point: 'in' | 'out', at: number = liveT) => {
    if (!track || !duration) { toast('Add a shot first', 'error'); return; }
    if (point === 'in' ? at > duration - KotOR.MIN_RANGE_SECONDS : at < KotOR.MIN_RANGE_SECONDS) {
      toast(point === 'in' ? 'Nothing plays after this point. Set the in point sooner' : 'Nothing plays before this point. Set the out point later', 'error');
      return;
    }
    editTrack((t) => KotOR.setRangePoint(t, point, at));
  };
  const clearRange = () => { if (track?.range) editTrack((t) => { delete t.range; }); };
  const goToRange = (point: 'in' | 'out') => scrub(point === 'in' ? range?.start ?? 0 : range?.end ?? duration);
  const removeShot = (index: number) => {
    const name = shotTitle(shots[index]);
    let cuesGone = 0;
    editTrack((t) => { cuesGone = KotOR.removeShot(t, index); });
    setSelection(null);
    toast(`${name}${cuesGone ? ` and its ${cuesGone} cue${cuesGone === 1 ? '' : 's'}` : ''} deleted (Ctrl+Z to undo)`);
  };
  const duplicateShot = (index: number) => editTrack((t) => { setSelection({ kind: 'shot', index: KotOR.duplicateShot(t, index) }); });
  const splitShot = (at: number = liveT) => {
    if (!KotOR.canSplitAt(shots, at)) { if (shots.length) toast('Move the playhead inside a shot to split it', 'error'); return; }
    editTrack((t) => { setSelection({ kind: 'shot', index: KotOR.splitShot(t, at) }); });
  };
  const removeCue = (index: number) => { editTrack((t) => { t.cues?.splice(index, 1); }); setSelection(null); };

  /** Change cue `index`; edits to one field in a row undo as one step, and a new time re-sorts the cues. */
  const editCue = (index: number, mutate: (cue: any) => void, field: string) => {
    editTrack((t) => {
      const cue = t.cues?.[index];
      if (!cue) return;
      mutate(cue);
      if (field === 't') {
        t.cues!.sort((a, b) => a.t - b.t);
        setSelection({ kind: 'cue', index: t.cues!.indexOf(cue) });
      }
    }, `cue:${index}:${field}`);
  };

  /** Is the cue on a locked lane; says so when it is. */
  const refuseLocked = (cue: { type: MachinimaCueType; tag?: string | null }): boolean => {
    if (!KotOR.isLaneLocked(track, KotOR.cueLaneId(cue))) return false;
    toast('That lane is locked. Unlock it on the timeline first', 'error');
    return true;
  };

  const setLane = (id: string, patch: { muted?: boolean; locked?: boolean }) => editTrack((t) => KotOR.setLane(t, id, patch));
  const moveLane = (id: string, index: number, drag: number) => editTrack((t) => KotOR.moveLane(t, id, index), `move-lane:${drag}`);
  const selectActor = (tag: string) => { setSelection({ kind: 'lane', id: `actor:${KotOR.actorKey(tag)}`, index: -1 }); };

  /** A new cast member, to be named and given an object in the inspector. */
  const addActor = () => editTrack((t) => { selectActor(KotOR.addActor(t, KotOR.freeActorName(t, 'Actor'), 'pc')); });

  const nameActor = (tag: string, name: string) => {
    const problem = KotOR.actorNameProblem(track, name, KotOR.findActor(track, tag));
    if (problem) { toast(problem, 'error'); return; }
    editTrack((t) => { selectActor(KotOR.nameActor(t, tag, name)); });
  };

  const recastActor = (tag: string, to: string) => {
    if (KotOR.isActorRef(to)) { toast('Pick an object in the area, not another cast member', 'error'); return; }
    editTrack((t) => { selectActor(KotOR.recastActor(t, tag, to)); });
  };

  const removeActor = (ref: string) => {
    const actor = KotOR.findActor(track, ref);
    if (!actor) return;
    editTrack((t) => KotOR.removeActor(t, ref));
    setSelection(null);
    toast(`${actor.name} is out of the cast (Ctrl+Z to undo)`);
  };

  const addCue = (type: MachinimaCueType, tag: string, t: number = liveT) => guard(() => {
    if (refuseLocked({ type, tag })) return;
    const index = Director().addCue(type, t, tag);
    setSelection({ kind: 'cue', index });
    refresh();
  });

  /** Copy a cue to just after it ends. */
  const duplicateCue = (index: number) => {
    const cue = cues[index];
    if (!cue || refuseLocked(cue)) return;
    const length = Director().cueSeconds(cue) || 1;
    const t = Math.min(cue.t + length, Math.max(cue.t, takeEnd));
    editTrack((tr) => { setSelection({ kind: 'cue', index: KotOR.duplicateCue(tr.cues!, index, t) }); });
  };

  const runCue = (cue: MachinimaCue) => guard(() => {
    const problems = KotOR.cueProblems(cue, track);
    if (problems.length) { toast(`This cue ${problems[0]}`, 'error'); return; }
    blurUi();
    Director().runCue(cue);
  });

  /** When the last of these ends (a cue with no length counts as a second, as `duplicateCue` has it). */
  const itemsEnd = (items: TrackItems): number => Math.max(
    ...items.shots.map((i) => shots[i].end), ...items.keys.map((i) => keys[i].t), ...items.cues.map((i) => cues[i].t + (Director().cueSeconds(cues[i]) || 1)));
  const itemsStart = (items: TrackItems): number => Math.min(
    ...items.shots.map((i) => shots[i].start), ...items.keys.map((i) => keys[i].t), ...items.cues.map((i) => cues[i].t));
  const markItems = (items: TrackItems) => editTrack((t) => {
    KotOR.setRangePoint(t, 'in', itemsStart(items));
    KotOR.setRangePoint(t, 'out', Math.min(duration, itemsEnd(items)));
  });

  const removeMany = (items: TrackItems, cut = false) => {
    let gone = { shots: 0, keys: 0, cues: 0, kept: 0 };
    editTrack((t) => {
      if (!cut) { gone = KotOR.removeItems(t, items); return; }
      const done = KotOR.cutItems(t, items);
      gone = done.gone;
      setClip(done.clip);
    });
    setSelection(null);
    const kept = gone.kept ? `${countOf(gone.kept, 'cue')} on locked lanes left as they are` : '';
    if (gone.shots + gone.keys + gone.cues) toast(`${describe(gone)} ${cut ? 'cut' : 'deleted'} (Ctrl+Z to undo)${kept ? `. ${kept}` : ''}`);
    else if (kept) toast(kept, 'error');
  };

  const hasItems = (items: TrackItems) => items.shots.length + items.keys.length + items.cues.length > 0;
  const copyPicked = (items: TrackItems = pickedItems(selection)) => {
    if (!track || !hasItems(items)) return;
    setClip(KotOR.copyItems(track, items));
    toast(`${describe({ shots: items.shots.length, keys: items.keys.length, cues: items.cues.length })} copied`);
  };
  const cutPicked = (items: TrackItems = pickedItems(selection)) => {
    if (!track || !hasItems(items)) return;
    // Nothing to cut leaves what was copied before.
    if (!items.shots.length && !items.keys.length && items.cues.every((i) => KotOR.isLaneLocked(track, KotOR.cueLaneId(cues[i])))) { refuseLocked(cues[items.cues[0]]); return; }
    removeMany(items, true);
  };

  /** Paste shots after shot `after`, or keys and cues at `at`. */
  const pasteItems = (from: TrackClip, at: number, after?: number) => {
    if (!track) { toast('Open a track or start a new one first', 'error'); return; }
    if ((from.shots.length || from.keys.length) && refuseGameCamera()) return;
    let left = 0;
    let items: TrackItems = { shots: [], keys: [], cues: [] };
    editTrack((t) => { ({ items, left } = KotOR.pasteClip(t, from, at, after)); });
    setSelection(selectItems(items));
    if (items.shots.length) scrub(KotOR.shotRanges(Director().track)[items.shots[0]].start);
    if (left) toast(`${left} not pasted: keys have to fit in the shot, and locked lanes take no cues`, 'error');
  };
  /** Shots go after the picked one, else at the cut nearest to the playhead. */
  const paste = (at: number = liveT) => {
    if (!clip) return;
    if (!track) { pasteItems(clip, at); return; }
    const picked = pickedItems(selection).shots;
    pasteItems(clip, at, picked.length ? Math.max(...picked) : KotOR.pasteAfter(track, at));
  };

  /** All of the shots when one is picked, else all of the keys and cues that are not locked. */
  const selectAll = () => {
    if (!track) return;
    setSelection(selectItems(pickedItems(selection).shots.length
      ? { shots: shots.map((s) => s.index), keys: [], cues: [] }
      : { shots: [], keys: [...shownKeys], cues: cues.map((_, i) => i).filter((i) => !KotOR.isLaneLocked(track, KotOR.cueLaneId(cues[i]))) }));
  };

  const duplicateMany = (items: TrackItems) => {
    if (track) pasteItems(KotOR.copyItems(track, items), itemsEnd(items), Math.max(...items.shots));
  };

  const removeSelected = () => {
    if (selection?.kind === 'many') removeMany(selection.items);
    else if (selection?.kind === 'key' && keys[selection.index]) {
      removeKey(selection.index);
    } else if (selection?.kind === 'shot' && shots[selection.index]) {
      removeShot(selection.index);
    } else if (selection?.kind === 'cue' && cues[selection.index]) {
      if (refuseLocked(cues[selection.index])) return;
      removeCue(selection.index);
      toast('Cue deleted (Ctrl+Z to undo)');
    }
  };

  const duplicateSelected = () => {
    if (selection?.kind === 'many') duplicateMany(selection.items);
    else if (selection?.kind === 'cue') duplicateCue(selection.index);
    else if (selection?.kind === 'shot') duplicateShot(selection.index);
  };

  const undo = () => {
    if (!Director().undo()) return;
    setSelection(null);
    refresh();
  };
  const redo = () => {
    if (!Director().redo()) return;
    setSelection(null);
    refresh();
  };

  /** From the map: select a key and hold the camera on it. */
  const selectKeyOnMap = (index: number) => {
    if (!keys[index]) return;
    setSelection({ kind: 'key', index });
    if (!busy) scrub(KotOR.keyViewTime(track!, index));
  };

  /** From the map: a key dragged to a new spot (its height stays). */
  const moveKeyOnMap = (index: number, x: number, y: number) => {
    if (busy) return;
    editTrack((t) => {
      const key = t.cameraKeys[index];
      if (!key) return;
      key.pos = [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000, key.pos[2]];
    }, `move:${index}`);
  };

  /** From the map: the key's turn handle dragged round (tilt and roll stay). */
  const turnKeyOnMap = (index: number, heading: number) => {
    if (busy) return;
    editTrack((t) => { const key = t.cameraKeys[index]; if (key) KotOR.turnKeyTo(key, heading); }, `turn:${index}`);
  };

  const setCameraMode = (next: DirectorCameraMode) => guard(() => {
    blurUi();
    if (!Director().setCameraMode(next, liveT)) {
      toast(next === 'track' ? 'Add a shot first: the track has nowhere to hold the camera'
        : 'The camera can only be moved in the open world (not in a menu, conversation or load)', 'error');
    }
  });

  /** The game's own camera films this track, so it takes no shots; says so. */
  const refuseGameCamera = (): boolean => {
    if (track?.camera !== 'game') return false;
    toast('The game\u2019s own camera films this track, so it has no shots', 'error');
    return true;
  };

  /** Say what was added, and leave the camera flying or hand it back, as set in the Add menu. */
  const added = (label: string) => {
    refresh();
    if (Director().cameraMode !== 'fly') toast(label, 'success');
    else if (prefs.afterKey === 'player') { Director().setCameraMode('player'); toast(`${label}. Back on the player camera`, 'success'); }
    else toast(`${label}. Still flying: Esc or Player returns to your character`, 'success');
  };

  /** Add a shot of the view, after the picked shot (or the picked key's), else at the end. */
  const addShot = (after?: number) => guard(() => {
    if (refuseGameCamera()) return;
    const picked = selection?.kind === 'shot' ? selection.index : selection?.kind === 'key' ? KotOR.shotOfKey(shots, selection.index)?.index : undefined;
    if (Director().state === 'scrub') Director().release();
    const index = Director().addShotFromView(after ?? picked);
    setSelection({ kind: 'shot', index });
    const shot = KotOR.shotRanges(Director().track)[index];
    added(`Shot ${index + 1} added, ${(shot.end - shot.start).toFixed(1)} s long`);
  });

  /** Add a key from the view, at the playhead or at `at`. */
  const addKey = (at: number = liveT) => guard(() => {
    if (refuseGameCamera()) return;
    if (Director().state === 'scrub') Director().release();
    const first = !Director().track?.cameraKeys.length;
    const { key, replaced } = Director().addKeyAtPlayhead(at);
    if (first) { setSelection({ kind: 'shot', index: 0 }); added('Shot 1 added'); return; }
    const index = Director().track!.cameraKeys.indexOf(key);
    setSelection({ kind: 'key', index });
    added(`Key ${keyNumber(index)} ${replaced ? 'replaced' : 'added'} at ${key.t.toFixed(1)} s`);
  });

  /** Replace a key's position and aim with what the screen shows now, keeping its time and easing. */
  const updateKeyFromView = (index: number) => guard(() => {
    if (Director().state === 'scrub') Director().release();
    Director().updateKeyFromView(index);
    setSelection({ kind: 'key', index });
    refresh();
    toast(`Key ${keyNumber(index)} updated from the view`, 'success');
  });

  /** Set when Save asked for a name first: committing the name then saves. */
  const saveAfterName = useRef(false);

  const save = async () => {
    const t = Director().track;
    if (!t) return;
    // A track that was never named gets a name before its first save.
    if (!Director().savedName && (!t.name.trim() || t.name === 'Untitled')) {
      saveAfterName.current = true;
      setNamingTrack(true);
      toast('Name the track, then press Enter to save it');
      return;
    }
    try {
      if (Director().savedName !== t.name && await Director().isSaved(t.name)
        && !window.confirm(`A saved track is already called "${t.name}". Replace it?`)) return;
      await Director().save();
      reloadSaved();
      toast(`Saved "${Director().track?.name}"`, 'success');
    } catch (error) { report(error); }
  };

  /** Name the loaded track (a saved one is renamed in the library too). */
  const nameTrack = async (name: string) => {
    setNamingTrack(false);
    try {
      await Director().renameTrack(name);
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
    if (!window.confirm(`Delete the saved track "${name}"?`)) return;
    try { await Director().remove(name); reloadSaved(); } catch (error) { report(error); }
  };

  const applyJson = () => {
    if (!json) return;
    try { Director().importJson(json.text); setJson(null); refresh(); toast('Track updated from JSON', 'success'); }
    catch (error) { setJson({ ...json, error: String((error as Error)?.message ?? error) }); }
  };

  const downloadJson = () => {
    const text = Director().exportJson();
    if (!text || text === 'null') return;
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(track?.name || 'track').replace(/[^\w-]+/g, '_')}.machinima.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const importFile = (file: File | undefined) => {
    if (!file) return;
    file.text().then((text) => { Director().importJson(text); refresh(); toast(`Imported "${Director().track?.name}"`, 'success'); }).catch(report);
  };

  const catalog: MachinimaPreset[] = useMemo(() => (open ? Director().presetCatalog() : []), [open]);
  const currentModule = open ? Director().currentModule() : null;
  // Tags a cue can name here; looked up again when the area changes or a cue is picked.
  const cueSelected = selection?.kind === 'cue';
  const sceneTags = useMemo(() => (open ? Director().sceneTags() : []), [open, currentModule, cueSelected, selection?.index]);

  const usePreset = async (preset: MachinimaPreset, travel: boolean) => {
    const name = preset.track.name;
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
  const editKeys = useRef({ addShot, addKey, splitShot, removeSelected, duplicateSelected, copyPicked, cutPicked, paste, selectAll, setRange, clearRange, goToRange, jumpKey, undo, redo, menu, capturing });
  editKeys.current = { addShot, addKey, splitShot, removeSelected, duplicateSelected, copyPicked, cutPicked, paste, selectAll, setRange, clearRange, goToRange, jumpKey, undo, redo, menu, capturing };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && (e.key === 'M' || e.key === 'm')) {
        e.preventDefault();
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
        } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyD') editKeys.current.duplicateSelected();
        else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyK') editKeys.current.splitShot();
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
        else if (plain && (e.code === 'Delete' || e.code === 'Backspace')) editKeys.current.removeSelected();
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
  const options = track?.options ?? {};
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
      <div className="mcount-sub">{status.trackName} · Esc to cancel</div>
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
            <span className="mtakebar-name">{status.trackName}</span>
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

  const selectedKey = selection?.kind === 'key' ? keys[selection.index] : undefined;
  const selectedCue = selection?.kind === 'cue' ? cues[selection.index] : undefined;
  const selectedShot = selection?.kind === 'shot' ? shots[selection.index] : undefined;
  const many = selection?.kind === 'many' ? selection.items : undefined;
  const selectedLane = selection?.kind === 'lane' ? lanes.find((l) => l.id === selection.id) : undefined;
  // Who a new cue can be for, and who is picked on the timeline (by a lane or one of its cues).
  const cueActors = lanes.filter((l) => l.kind === 'actor').map((l) => ({ tag: l.tag!, name: laneTitle(l, track, sceneTags).name }));
  if (!cueActors.some((a) => a.tag === 'pc')) cueActors.unshift({ tag: 'pc', name: 'Your character' });
  const pickedLane = selectedLane ?? (selectedCue && lanes.find((l) => l.id === KotOR.cueLaneId(selectedCue)));

  // --- menus ------------------------------------------------------------------

  const cueItems = (kind: CueLaneKind, tag: string, t: number): MenuEntry[] => KotOR.cueTypesOn(kind).map((type) => ({
    label: KotOR.CUE_INFO[type].label, hint: KotOR.CUE_INFO[type].hint, run: () => addCue(type, tag, t),
  }));
  const laneLocked = (id: string) => KotOR.isLaneLocked(track, id);

  const clipName = clip ? describe({ shots: clip.shots.length, keys: clip.keys.length, cues: clip.cues.length }).toLowerCase() : '';
  /** Paste, when something was copied. */
  const pasteEntry = (t: number): MenuEntry[] => (clip ? [{
    label: `Paste ${clipName}`, hint: clip.shots.length ? 'After the picked shot, or at the nearest cut' : `From ${t.toFixed(2)} s`, shortcut: t === liveT ? 'Ctrl V' : undefined, run: () => paste(t),
  }] : []);
  const cutCopy = (items: TrackItems, noCut = false): MenuEntry[] => [
    { label: 'Cut', shortcut: 'Ctrl X', disabled: noCut, run: () => cutPicked(items) },
    { label: 'Copy', shortcut: 'Ctrl C', run: () => copyPicked(items) },
  ];

  /** What can be done with several things at once. */
  const manyEntries = (items: TrackItems): MenuEntry[] => [
    { heading: `${describe({ shots: items.shots.length, keys: items.keys.length, cues: items.cues.length })} picked` },
    ...cutCopy(items),
    { label: 'Duplicate', shortcut: 'Ctrl D', run: () => duplicateMany(items) },
    { label: 'Set in and out points here', hint: 'Previews and takes then play only this part', run: () => markItems(items) },
    'line',
    { label: 'Delete', shortcut: 'Del', danger: true, run: () => removeMany(items) },
  ];

  const rulerEntries = (t: number): MenuEntry[] => [
    { heading: `At ${t.toFixed(2)} s` },
    { label: 'Set in point', hint: 'Previews and takes start here', shortcut: t === liveT ? 'I' : undefined, disabled: !duration, run: () => setRange('in', t) },
    { label: 'Set out point', hint: 'Previews and takes end here', shortcut: t === liveT ? 'O' : undefined, disabled: !duration, run: () => setRange('out', t) },
    { label: 'Clear in and out points', hint: 'Play the whole track', shortcut: 'Ctrl Shift X', disabled: !track?.range, run: clearRange },
    'line',
    ...addEntries(t),
  ];

  /** Everything that can be added at `t`. */
  const addEntries = (t: number): MenuEntry[] => [
    ...pasteEntry(t),
    { label: 'Shot from this view', hint: 'A new shot after the picked one, or at the end', shortcut: 'N', run: () => addShot() },
    'line',
    { heading: `Add at ${t.toFixed(2)} s` },
    { label: 'Key from this view', hint: 'A camera key where the camera is now', shortcut: t === liveT ? 'K' : undefined, run: () => addKey(t) },
    'line',
    { heading: 'Cue' },
    ...cueActors.map((a): MenuEntry => ({ label: a.name, disabled: laneLocked(`actor:${KotOR.actorKey(a.tag)}`), items: cueItems('actor', a.tag, t) })),
    { label: 'Aim and focus', disabled: laneLocked('look'), items: cueItems('look', pickedLane?.tag ?? 'pc', t) },
    { label: 'Picture', disabled: laneLocked('picture'), items: cueItems('picture', 'pc', t) },
    { label: 'Scene', disabled: laneLocked('scene'), items: cueItems('scene', pickedLane?.tag ?? 'pc', t) },
    'line',
    { label: 'Actor', hint: 'A named part in the cast, with its own lane', run: addActor },
  ];

  const keyOptions: MenuEntry[] = [
    { heading: 'After adding a shot or key' },
    { label: 'Keep flying', checked: prefs.afterKey === 'fly', run: () => setPref('afterKey', 'fly') },
    { label: 'Return to player', checked: prefs.afterKey === 'player', run: () => setPref('afterKey', 'player') },
  ];

  const nameShot = (index: number) => { setSelection({ kind: 'shot', index }); setPref('inspector', true); setNaming(`shot:${index}`); };

  const shotEntries = (index: number, t: number): MenuEntry[] => [
    { heading: `${shotTitle(shots[index])}, at ${t.toFixed(2)} s` },
    { label: 'Key from this view', hint: 'A camera key where the camera is now', run: () => addKey(t) },
    { label: 'Split here', shortcut: 'Ctrl K', disabled: !KotOR.canSplitAt(shots, t), run: () => splitShot(t) },
    { label: 'Trim start to here', disabled: !KotOR.canSplitAt(shots, t), run: () => trimShotStart(index, t - shots[index].start) },
    { label: 'Trim end to here', disabled: !KotOR.canSplitAt(shots, t), run: () => setShotLength(index, t - shots[index].start) },
    'line',
    ...(shots.length > 1 ? [
      { label: 'Move earlier', disabled: index === 0, run: () => moveShot(index, index - 1) },
      { label: 'Move later', disabled: index === shots.length - 1, run: () => moveShot(index, index + 1) },
      'line' as const,
    ] : []),
    { label: 'New shot after this', hint: 'From where the camera is now', shortcut: 'N', run: () => addShot(index) },
    { label: 'Duplicate', hint: 'The camera only; its cues stay with this one', shortcut: 'Ctrl D', run: () => duplicateShot(index) },
    ...cutCopy({ shots: [index], keys: [], cues: [] }),
    ...pasteEntry(t),
    { label: 'Set in and out points here', hint: 'Previews and takes then play only this shot', run: () => markItems({ shots: [index], keys: [], cues: [] }) },
    { label: 'Rename', run: () => nameShot(index) },
    'line',
    { label: 'Delete shot', hint: 'With the cues during it; later shots move up', shortcut: 'Del', danger: true, run: () => removeShot(index) },
  ];

  const keyEntries = (index: number): MenuEntry[] => [
    { label: 'Update from this view', hint: 'Take the position and aim the camera has now', run: () => updateKeyFromView(index) },
    { label: 'Easing', items: EASES.map((e) => ({ label: e.label, hint: e.hint, checked: (keys[index].ease ?? 'linear') === e.id, run: () => editKey(index, { ease: e.id }) })) },
    'line',
    ...cutCopy({ shots: [], keys: [index], cues: [] }),
    'line',
    { label: 'Delete key', shortcut: 'Del', danger: true, run: () => removeKey(index) },
  ];

  const cueEntries = (index: number): MenuEntry[] => {
    const cue = cues[index];
    const locked = laneLocked(KotOR.cueLaneId(cue));
    return [
      ...(locked ? [{ heading: 'This lane is locked' }] : []),
      { label: 'Run now', hint: 'Try this cue on its own', disabled: KotOR.cueProblems(cue, track).length > 0, run: () => runCue(cue) },
      { label: 'Duplicate', shortcut: 'Ctrl D', disabled: locked, run: () => duplicateCue(index) },
      ...cutCopy({ shots: [], keys: [], cues: [index] }, locked),
      'line',
      { label: 'Delete cue', shortcut: 'Del', danger: true, disabled: locked, run: () => removeCue(index) },
    ];
  };

  const nameLane = (lane: CueLane) => { setSelection({ kind: 'lane', id: lane.id, index: -1 }); setPref('inspector', true); setNaming(lane.id); };

  const laneEntries = (lane: CueLane): MenuEntry[] => {
    const cast = lane.kind === 'actor' && !!KotOR.findActor(track, lane.tag);
    return [
      { label: 'Add cue', disabled: lane.locked, items: [{ heading: `At ${liveT.toFixed(2)} s` }, ...cueItems(lane.kind, lane.tag ?? 'pc', liveT)] },
      'line',
      { label: lane.muted ? 'Unmute' : 'Mute', hint: 'Takes and previews skip a muted lane', run: () => setLane(lane.id, { muted: !lane.muted }) },
      { label: lane.locked ? 'Unlock' : 'Lock', hint: 'Cues on a locked lane stay as they are', run: () => setLane(lane.id, { locked: !lane.locked }) },
      ...(lane.kind === 'actor' ? [{ label: cast ? 'Rename' : 'Name this actor', run: () => nameLane(lane) }] : []),
      ...(cast ? ['line' as const, { label: 'Remove from cast', hint: 'Its cues stay, and use the object\u2019s tag again', danger: true, run: () => removeActor(lane.tag!) }] : []),
    ];
  };

  const openMenu = (label: string, entries: MenuEntry[], x: number, y: number, above = false) =>
    setMenu({ id: ++menuId.current, label, entries, x, y, above });

  /** A right click on the timeline: pick what it was on, and list what can be done there. */
  const timelineMenu = (target: MenuTarget, x: number, y: number) => {
    const picked = selection?.kind === 'many' ? selection.items : null;
    if (picked && ((target.kind === 'key' && picked.keys.includes(target.index)) || (target.kind === 'cue' && picked.cues.includes(target.index)) || (target.kind === 'shot' && picked.shots.includes(target.index)))) {
      openMenu('Picked', manyEntries(picked), x, y);
    } else if (target.kind === 'key') { setSelection(target); openMenu('Key', keyEntries(target.index), x, y); }
    else if (target.kind === 'cue') { setSelection(target); openMenu('Cue', cueEntries(target.index), x, y); }
    else if (target.kind === 'shot') { setSelection({ kind: 'shot', index: target.index }); openMenu('Shot', shotEntries(target.index, target.t), x, y); }
    else if (target.kind === 'laneName') { setSelection({ kind: 'lane', id: target.lane.id, index: -1 }); openMenu('Lane', laneEntries(target.lane), x, y); }
    else if (target.kind === 'lane') {
      const { lane, t } = target;
      const name = laneTitle(lane, track, sceneTags).name;
      openMenu('Add a cue', lane.locked
        ? [{ heading: `${name} is locked` }, { label: 'Unlock', run: () => setLane(lane.id, { locked: false }) }]
        : [{ heading: `${name}, add at ${t.toFixed(2)} s` }, ...pasteEntry(t), ...cueItems(lane.kind, lane.tag ?? 'pc', t)], x, y);
    } else if (target.kind === 'ruler') { openMenu('Timeline', rulerEntries(target.t), x, y);
    } else if (target.kind === 'camera') {
      openMenu('Camera', [{ label: shots.length ? 'New shot at the end' : 'New shot', hint: 'From where the camera is now', shortcut: 'N', run: () => addShot(shots.length - 1) }, ...pasteEntry(target.t), 'line', ...keyOptions], x, y);
    } else openMenu('Add', addEntries(target.t), x, y);
  };
  const keyShot = selectedKey ? KotOR.shotOfKey(shots, selection!.index) : undefined;
  const loadedPreset = catalog.find((p) => p.track.name === track?.name);
  const graphics = track?.graphics ?? {};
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
              const t = preset.track;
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
                      <span>{timecode(t.duration ?? 0)}</span>
                      <span className="msep" />
                      <span>{t.camera === 'game' ? 'Game camera' : shotCount(KotOR.shotRanges(t).length)}</span>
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
            {saved.length === 0 && <div className="mempty">Saved tracks live in this browser. Build one and press Save.</div>}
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
        <IconButton title="Export JSON" onClick={downloadJson} disabled={!track}><IconDownload size={14} /></IconButton>
        <IconButton title="Edit JSON" onClick={() => setJson({ text: Director().exportJson() ?? '', error: null })}><IconCode size={14} /></IconButton>
      </footer>
    </aside>
  );

  // --- inspector --------------------------------------------------------------

  /** The selected shot, key, cue or lane, and only that. */
  const selected = (
    <>
      {many && track && (
        <>
          <div className="mkeyhead">
            <span className="mkeyhead-icon">{many.shots.length ? <IconFilm size={12} /> : <IconKeyframe size={11} />}</span>
            <div>
              <div className="mkeyhead-title">{describe({ shots: many.shots.length, keys: many.keys.length, cues: many.cues.length })}</div>
              <div className="mkeyhead-sub">{itemsStart(many).toFixed(2)} to {itemsEnd(many).toFixed(2)} s</div>
            </div>
            <IconButton title="Go to the first of these" onClick={() => scrub(itemsStart(many))}><IconEye size={14} /></IconButton>
          </div>
          {many.keys.length > 0 && (
            <Section title="Easing">
              <EasePicker value={many.keys.every((i) => (keys[i].ease ?? 'linear') === (keys[many.keys[0]].ease ?? 'linear')) ? keys[many.keys[0]].ease ?? 'linear' : null}
                onPick={(ease) => editTrack((t) => { for (const i of many.keys) t.cameraKeys[i].ease = ease; })} />
            </Section>
          )}
          {many.shots.length > 0 && (
            <Section title="Movement">
              <EasePicker value={many.shots.every((i) => KotOR.shotEase(track, shots[i]) === KotOR.shotEase(track, shots[many.shots[0]])) ? KotOR.shotEase(track, shots[many.shots[0]]) : null}
                onPick={(ease) => editTrack((t) => { for (const i of many.shots) KotOR.setShotEase(t, i, ease); })} />
            </Section>
          )}
          <p className="mnote">Drag any of them on the timeline to move them all.</p>
          <div className="mrow">
            <button type="button" className="mbtn mbtn-danger mbtn-sm" title="Delete these (Delete)" onClick={() => removeMany(many)}><IconTrash size={12} /> Delete</button>
          </div>
        </>
      )}
      {selectedShot && track && (
        <>
          <div className="mkeyhead">
            <span className="mkeyhead-icon"><IconFilm size={12} /></span>
            <div>
              <div className="mkeyhead-title">{shotTitle(selectedShot)} <em>{selectedShot.name ? `shot ${selectedShot.index + 1} ` : ''}of {shots.length}</em></div>
              <div className="mkeyhead-sub">{selectedShot.start.toFixed(2)} to {selectedShot.end.toFixed(2)} s</div>
            </div>
            <IconButton title="View the start of this shot" onClick={() => scrub(selectedShot.start)}><IconEye size={14} /></IconButton>
          </div>
          <Section title="Shot">
            <label className="mfield mfield-wide">
              <span className="mfield-label">Name</span>
              <span className="mfield-box"><CommitInput key={selectedShot.index} value={selectedShot.name ?? ''} placeholder={`Shot ${selectedShot.index + 1}`} maxLength={40}
                autoFocus={naming === `shot:${selectedShot.index}`} onCancel={() => setNaming(null)}
                onCommit={(name) => { setNaming(null); editTrack((t) => { t.shots![selectedShot.index].name = name; }); }} /></span>
            </label>
            <CommitNumber key={selectedShot.index} label="Length" unit="s" step={0.5} min={KotOR.MIN_SHOT_SECONDS} value={selectedShot.end - selectedShot.start}
              onCommit={(v) => setShotLength(selectedShot.index, v)} />
            <p className="mnote">Later shots and their cues move along with it.</p>
          </Section>
          <Section title="Movement">
            {selectedShot.first === selectedShot.last
              ? <p className="mnote">The camera holds still. To make it move, fly to where it should end up and press <strong>Key</strong> (<kbd>K</kbd>).</p>
              : <EasePicker value={KotOR.shotEase(track, selectedShot)} onPick={(ease) => editTrack((t) => KotOR.setShotEase(t, selectedShot.index, ease))} />}
          </Section>
          <div className="mrow">
            <button type="button" className="mbtn mbtn-danger mbtn-sm" title="Delete shot (Delete)" onClick={() => removeShot(selectedShot.index)}><IconTrash size={12} /> Delete</button>
          </div>
        </>
      )}
      {selectedKey && selection && (() => {
        const aim = aimLabel(selectedKey);
        return (
          <>
            <div className="mkeyhead">
              <span className="mkeyhead-icon"><IconKeyframe size={12} /></span>
              <div>
                <div className="mkeyhead-title">Key {keyNumber(selection.index)} <em>of {shownKeys.length}</em></div>
                <div className="mkeyhead-sub">{keyShot && shotTitle(keyShot)} · {selectedKey.t.toFixed(2)} s</div>
              </div>
              <IconButton title="View this key" onClick={() => scrub(KotOR.keyViewTime(track!, selection.index))}><IconEye size={14} /></IconButton>
            </div>

            <Section title="Timing">
              <div className="mgrid2">
                <CommitNumber key={selection.index} label="Time" unit="s" step={0.1} min={keyShot?.start} max={keyShot?.end} value={selectedKey.t} onCommit={(v) => editKey(selection.index, { t: v })} />
                <NumberField label="Roll" unit="°" step={1} value={selectedKey.roll ?? 0} onChange={(v) => editKey(selection.index, { roll: v })} />
              </div>
              <div className="mfield-label mfield-label-block">Easing to next key</div>
              <EasePicker value={selectedKey.ease ?? 'linear'} onPick={(ease) => editKey(selection.index, { ease })} />
            </Section>

            <Section title="Lens" aside={<span className="mval">{Math.round(selectedKey.fov ?? 55)}°</span>}>
              <input className="mrange" type="range" min={10} max={110} step={1} value={selectedKey.fov ?? 55}
                onChange={(e) => editKey(selection.index, { fov: Number(e.target.value) })} />
              <div className="mrange-scale"><span>Tele</span><span>Normal</span><span>Wide</span></div>
            </Section>

            <Section title="Camera">
              <dl className="mprops">
                <dt>Aim</dt><dd><span className="mbadge">{aim.kind}</span> {aim.detail}</dd>
                <dt>Position</dt><dd className="mmono">{selectedKey.pos.map((n) => n.toFixed(2)).join('  ')}</dd>
              </dl>
              <div className="mrow">
                <button type="button" className="mbtn mbtn-ghost mbtn-sm mgrow" onClick={() => updateKeyFromView(selection.index)}
                  title="Fly the camera to a new spot, then take its position and aim">
                  <IconCamera size={12} /> Update from view
                </button>
                <button type="button" className="mbtn mbtn-danger mbtn-sm" title="Delete key (Delete)" onClick={() => removeKey(selection.index)}>
                  <IconTrash size={12} /> Delete
                </button>
              </div>
            </Section>
          </>
        );
      })()}

      {selectedCue && selection && (
        <CueEditor
          cue={selectedCue}
          track={track}
          edit={(mutate, field) => editCue(selection.index, mutate, field)}
          onView={() => scrub(selectedCue.t)}
          onRun={() => runCue(selectedCue)}
          onJson={() => setJson({ text: Director().exportJson() ?? '', error: null })}
          onDelete={() => removeCue(selection.index)}
          playerSpot={() => Director().playerSpot()}
        />
      )}

      {selectedLane && track && (
        <LaneEditor
          lane={selectedLane}
          name={laneTitle(selectedLane, track, sceneTags).name}
          track={track}
          here={!!Director().findObject(selectedLane.tag ?? 'pc')}
          naming={naming === selectedLane.id}
          onNamed={() => setNaming(null)}
          onSet={(patch) => setLane(selectedLane.id, patch)}
          onName={(name) => nameActor(selectedLane.tag!, name)}
          onRecast={(tag) => recastActor(selectedLane.tag!, tag)}
          onRemove={() => removeActor(selectedLane.tag!)}
        />
      )}

    </>
  );

  /** Nothing selected: the track itself. */
  const trackSettings = track ? (
    <>
      <div className="mkeyhead">
        <span className="mkeyhead-icon"><IconFilm size={12} /></span>
        <div>
          <div className="mkeyhead-title">Track settings</div>
          <div className="mkeyhead-sub">{track.camera === 'game' ? 'Game camera' : shotCount(shots.length)} · {duration.toFixed(2)} s</div>
        </div>
      </div>
      {!keys.length && track.camera !== 'game' && (
        <Section title="Start a shot">
          <ol className="msteps">
            <li>Press <strong>Fly</strong> (or <kbd>F8</kbd>) and frame the shot: <kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> to move, hold right mouse to look.</li>
            <li>Press <strong>Shot</strong> (or <kbd>N</kbd>). It holds that view for {KotOR.NEW_SHOT_SECONDS} seconds.</li>
            <li>To make it move, fly to where it should end up and press <strong>Key</strong> (or <kbd>K</kbd>).</li>
            <li>Press <strong>Player</strong> (or <kbd>Esc</kbd>) to get your character back.</li>
          </ol>
        </Section>
      )}
      <Section title="Track">
        <label className="mfield mfield-wide">
          <span className="mfield-label">Name</span>
          <span className="mfield-box"><CommitInput value={track.name} label="Track name" onCommit={nameTrack} /></span>
        </label>
        <label className="mfield mfield-wide">
          <span className="mfield-label">Description</span>
          <span className="mfield-box"><textarea rows={3} value={track.description ?? ''} placeholder="What the shot shows"
            onChange={(e) => { const v = e.target.value; editTrack((t) => { if (v) t.description = v; else delete t.description; }, 'description'); }} /></span>
        </label>
        <div className="mrow mrow-between">
          <span className="mfield-label">Module <span className="mmono">{track.module ?? 'any'}</span></span>
          <button type="button" className="mbtn mbtn-ghost mbtn-sm" disabled={!currentModule || track.module === currentModule}
            onClick={() => editTrack((t) => { t.module = currentModule!; })}>Use current</button>
        </div>
      </Section>

      <Section title="Start mark" aside={track.mark && <span className="mval mmono">{track.mark.pos.map((n) => n.toFixed(1)).join(', ')}</span>}>
        <div className="mmap"><PathGlyph track={track} width={272} height={128} progress={duration ? liveT / duration : 0} /></div>
        <div className="mrow">
          <button type="button" className="mbtn mbtn-ghost mbtn-sm mgrow" onClick={() => guard(() => { Director().setMarkFromPlayer(); refresh(); toast('Mark set where the character stands', 'success'); })}>
            <IconPin size={12} /> Set mark here
          </button>
          <button type="button" className="mbtn mbtn-ghost mbtn-sm mgrow" disabled={!track.mark} onClick={() => { if (!Director().placeOnMark()) toast('No mark set', 'error'); }}>
            <IconTarget size={12} /> Put on mark
          </button>
        </div>
        {!track.mark && <p className="mnote">No mark: each take starts wherever the character stands.</p>}
      </Section>

      <Section title="Focus" aside={
        <Switch label="" checked={!!track.focus} onChange={(on) => editTrack((t) => { if (on) t.focus = { tag: 'pc' }; else delete t.focus; })} />
      }>
        {track.focus
          ? <FocusEditor focus={track.focus} tagList={TAG_LIST_ID} onChange={(focus, field) => editTrack((t) => { t.focus = focus; }, `focus:${field}`)} />
          : <p className="mnote">Everything is sharp. Turn this on to keep one thing sharp and soften the rest.</p>}
        <div className="mswitches">
          <Switch label="Show while editing" hint="Previews and takes always show it" checked={prefs.showFocus} onChange={(v) => setPref('showFocus', v)} />
        </div>
        <p className="mnote">Add a Focus cue to pull focus during the take.</p>
      </Section>

      <Section title="Filter">
        <FilterEditor filter={track.filter} onChange={(filter, field) => editTrack((t) => { if (filter) t.filter = filter; else delete t.filter; }, `filter:${field}`)} />
        <div className="mswitches">
          <Switch label="Show while editing" hint="Previews always show it" checked={prefs.showFilter} onChange={(v) => setPref('showFilter', v)} />
          <Switch label="Record clean" hint="Leave the filter out of takes" checked={!!options.recordClean}
            onChange={(v) => editTrack((t) => { t.options = { ...(t.options ?? {}), recordClean: v }; })} />
        </div>
        <p className="mnote">Filters go under the bars, the fades and the HUD. Add a Filter cue to change it during the take.</p>
      </Section>

      <Section title="Graphics for takes" aside={
        <Switch label="" checked={graphicsOn} onChange={(on) => editTrack((t) => { if (on) t.graphics = { ...KotOR.ALL_ENHANCED }; else delete t.graphics; })} />
      }>
        <p className="mnote">{graphicsOn ? 'Turned on for this track’s previews and takes, then put back.' : 'Takes use the player’s own graphics settings.'}</p>
        {graphicsOn && (
          <div className="mtoggles">
            {GRAPHICS.map((g) => {
              const on = (graphics[g.id] ?? 0) > 0;
              return (
                <button key={g.id} type="button" className={`mtoggle${on ? ' is-on' : ''}`}
                  onClick={() => editTrack((t) => {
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
      <div className="mhint-title">No track loaded</div>
      <p>Pick a preset from the library, open a saved track, or start a new one.</p>
      <button type="button" className="mbtn mbtn-primary" onClick={() => { Director().create('Untitled'); refresh(); }}><IconPlus size={13} /> New track</button>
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
          <NumberField label="Countdown" unit="s" min={0} max={30} value={countdownSeconds} onChange={(v) => editTrack((t) => { t.options = { ...(t.options ?? {}), countdown: v }; })} disabled={!track} />
          <NumberField label="Frame rate" unit="fps" min={1} max={240} value={options.fps ?? 60} onChange={(v) => editTrack((t) => { t.options = { ...(t.options ?? {}), fps: v }; })} disabled={!track || mode !== 'builtin'} />
          <NumberField label="Tail" unit="s" min={0} step={0.5} value={options.tail ?? 0.5} onChange={(v) => editTrack((t) => { t.options = { ...(t.options ?? {}), tail: v }; })} disabled={!track} />
        </div>
        <span className="mfield-label mfield-label-block">Resolution</span>
        <Segmented size="sm" value={resolutionId(options.resolution)} options={RESOLUTIONS.map(({ id, label, hint }) => ({ id, label, hint }))}
          onChange={(id) => editTrack((t) => {
            // Custom starts from the size in use, so the fields have something to edit.
            const size = id === 'custom' ? (t.options?.resolution ?? [1920, 1080]) : RESOLUTIONS.find((r) => r.id === id)?.size ?? null;
            t.options = { ...(t.options ?? {}), resolution: size ? [size[0], size[1]] : null };
          })} />
        {options.resolution && (
          <div className="mgrid2 mgrid-top">
            <NumberField label="Width" unit="px" min={16} max={MAX_SIDE} value={options.resolution[0]} disabled={!track}
              onChange={(v) => editTrack((t) => { const r = t.options?.resolution ?? [1920, 1080]; t.options = { ...(t.options ?? {}), resolution: [clampSide(v), r[1]] }; })} />
            <NumberField label="Height" unit="px" min={16} max={MAX_SIDE} value={options.resolution[1]} disabled={!track}
              onChange={(v) => editTrack((t) => { const r = t.options?.resolution ?? [1920, 1080]; t.options = { ...(t.options ?? {}), resolution: [r[0], clampSide(v)] }; })} />
          </div>
        )}
        <p className="mnote">{options.resolution
          ? `Previews and takes render at ${options.resolution[0]} × ${options.resolution[1]}, fitted into the window with black bars.`
          : 'Previews and takes render at the size of the game window.'}</p>
        <div className="mswitches">
          <Switch label="Hide HUD" hint="Clean frames" checked={options.hideHud ?? true} disabled={!track}
            onChange={(v) => editTrack((t) => { t.options = { ...(t.options ?? {}), hideHud: v }; })} />
          <Switch label="Game audio" hint={options.frameStep ? 'Saved beside the video as a WAV' : 'Mixed into the WebM'} checked={audio} disabled={mode !== 'builtin'} onChange={setAudio} />
          <Switch label="Frame by frame" hint="Smooth at any size; slower" checked={!!options.frameStep} disabled={!track || mode !== 'builtin'}
            onChange={(v) => editTrack((t) => { t.options = { ...(t.options ?? {}), frameStep: v }; })} />
        </div>
        {options.frameStep && mode === 'builtin' && (
          <p className="mnote">The game steps exactly one frame at a time while recording, however long each takes to draw, and saves an IVF video (open it in VLC or convert it with ffmpeg).{audio ? " The game's sound is rendered in step and saved beside it as a WAV that starts on the first frame." : ' Game audio is off, so the take is silent.'}</p>
        )}
    </>
  );

  const somethingSelected = !!(many || selectedShot || selectedKey || selectedCue || selectedLane);
  const inspector = prefs.inspector && (
    <aside className="mpane minspector" onKeyDown={stopKeys} onKeyUp={stopKeys}>
      <header className="mpane-head">
        <span className="mpane-title"><IconSliders size={14} /> Inspector</span>
        {somethingSelected && (
          <button type="button" className="mbtn mbtn-ghost mbtn-sm" title="Deselect, and show the track's own settings" onClick={() => setSelection(null)}>Track settings</button>
        )}
      </header>
      <div className="mpane-body">{somethingSelected ? selected : trackSettings}</div>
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
  const canPlay = playable(track);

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
          <div className="mtrackname">
            {track && namingTrack ? (
              <CommitInput className="mtrackname-input" value={track.name} label="Track name" autoFocus onCommit={nameTrack}
                onCancel={() => { setNamingTrack(false); saveAfterName.current = false; }} />
            ) : track ? (
              <button type="button" className="mtrackname-label" title="Rename the track" onClick={() => setNamingTrack(true)}>
                {track.name}<IconRename size={12} />
              </button>
            ) : <span className="mtrackname-label">No track</span>}
            <span className={`mstate is-${state} is-cam-${status.cameraMode}`}>{stateLabel}</span>
          </div>
          <IconButton title="Save track" onClick={save} disabled={!track}><IconSave size={14} /></IconButton>
          <IconButton title="Undo (Ctrl+Z)" onClick={undo} disabled={!status.canUndo || busy}><IconUndo size={14} /></IconButton>
          <IconButton title="Redo (Ctrl+Y)" onClick={redo} disabled={!status.canRedo || busy}><IconRedo size={14} /></IconButton>
        </div>

        <div className="mtransport-center">
          <IconButton title="Go to start" onClick={() => scrub(0)} disabled={!track}><IconToStart /></IconButton>
          <IconButton title="Previous key ([)" onClick={() => jumpKey(-1)} disabled={!keys.length}><IconPrevKey /></IconButton>
          <button type="button" className={`mplay${previewing ? ' is-playing' : ''}`} onClick={togglePreview} disabled={!canPlay}
            title={previewing ? 'Stop preview (Shift+F9)' : 'Preview from the playhead (Shift+F9)'}>
            {previewing ? <IconStop size={15} /> : <IconPlay size={15} />}
          </button>
          <IconButton title="Next key (])" onClick={() => jumpKey(1)} disabled={!keys.length}><IconNextKey /></IconButton>
          <IconButton title="Go to end" onClick={() => scrub(duration)} disabled={!duration}><IconToEnd /></IconButton>
          <div className="mtimecode">
            <span className="mtimecode-now">{timecode(liveT, true)}</span>
            <span className="mtimecode-total">{timecode(duration, true)}</span>
          </div>
          <Segmented size="sm" label="Camera" className="mcammode" value={status.cameraMode} onChange={setCameraMode}
            options={CAMERA_MODES.map((m) => ({ ...m, disabled: busy || (m.id === 'track' && !keys.length) }))} />
        </div>

        <div className="mtransport-right">
          <button type="button" className="mbtn mbtn-ghost" onClick={() => addShot()} disabled={busy} title="Add a shot of the current view, after the picked shot or at the end (N)">
            <IconFilm size={12} /> Shot
          </button>
          <button type="button" className="mbtn mbtn-ghost" onClick={() => addKey()} disabled={busy} title="Add a key from the current view (K)">
            <IconKeyframe size={11} /> Key
          </button>
          <button type="button" className="mbtn mbtn-ghost" aria-haspopup="menu" disabled={busy} title="Add a shot, key, cue or actor"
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
        track={track}
        time={liveT}
        duration={duration}
        selection={selection}
        locked={previewing}
        names={sceneTags}
        onSelect={setSelection}
        onScrub={scrub}
        onRetime={retime}
        onRetimeCue={retimeCue}
        onCueLength={dragCueLength}
        onShotLength={dragShotLength}
        onTrimStart={trimShotStart}
        onMoveShots={moveShots}
        onMoveItems={moveItems}
        range={range}
        onRange={dragRange}
        snapping={prefs.snapping}
        onSnapping={(on) => setPref('snapping', on)}
        onSetLane={setLane}
        onMoveLane={moveLane}
        onAddActor={addActor}
        onMenu={timelineMenu}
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
          {status.cameraMode !== 'track' && <><i className="is-view" />View</>}
        </span>
        <IconButton title={prefs.mapLarge ? 'Smaller' : 'Larger'} active={prefs.mapLarge} onClick={() => setPref('mapLarge', !prefs.mapLarge)}>
          <IconExpand size={12} />
        </IconButton>
        <IconButton title="Hide map" onClick={() => setPref('map', false)}><IconClose size={11} /></IconButton>
      </header>
      <div className="mmap-body">
        <PathMap
          track={track}
          revision={tick}
          time={liveT}
          selection={selection}
          holding={state !== 'idle'}
          onSelectKey={selectKeyOnMap}
          onMoveKey={moveKeyOnMap}
          onTurnKey={turnKeyOnMap}
        />
        {!keys.length && <p className="mmap-empty">Add a shot to see the camera path</p>}
      </div>
      <footer className="mmap-foot">Drag a key to move it, its white handle to turn it · Wheel zooms · Drag to pan · Double-click to fit</footer>
    </div>
  );

  return (
    <>
      {countdownOverlay}
      <div className={`mstudio${previewing ? ' is-previewing' : ''}${prefs.library ? ' has-library' : ''}${prefs.inspector ? ' has-inspector' : ''}`}
        style={{ '--dock-h': `${dockHeight}px` } as React.CSSProperties}>
        {library}
        {inspector}
        {flyCard}
        {mapCard}
        {dock}
        {capture}
        {menu && <Menu key={menu.id} menu={menu} onClose={() => setMenu(null)} />}
        <TagList tags={sceneTags} track={track} />
      </div>
      {toastStack}
      {json && (
        <div className="mmodal-backdrop" onKeyDown={stopKeys} onKeyUp={stopKeys} onClick={(e) => { if (e.target === e.currentTarget) setJson(null); }}>
          <div className="mmodal" role="dialog" aria-label="Track JSON">
            <header className="mpane-head">
              <span className="mpane-title"><IconCode size={14} /> Track JSON</span>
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

/** How many of each, as in "2 keys and 3 cues". */
const describe = (n: { shots: number; keys: number; cues: number }): string => {
  const parts = [n.shots && countOf(n.shots, 'shot'), n.keys && countOf(n.keys, 'key'), n.cues && countOf(n.cues, 'cue')].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : String(parts[0] ?? '');
};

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

