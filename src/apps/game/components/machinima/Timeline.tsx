import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as KotOR from "@apps/game/KotOR";
import type { CueLane, MachinimaCue, MachinimaTrack, ShotRange, TrackItems } from "@apps/game/KotOR";
import { IconButton } from "./controls";
import { IconEye, IconEyeOff, IconLock, IconMagnet, IconMinus, IconPlus, IconUnlock } from "./icons";

/**
 * The machinima timeline: a ruler, the camera lane (one clip per shot, end to
 * end, with its keys as diamonds), then a lane for each actor with cues
 * and for the camera's aim and focus, the picture and the scene, under one playhead.
 * Drag on the ruler to scrub, and on an empty lane to pick what a box
 * touches; Ctrl or Shift and a click picks one more. Drag a key or cue to retime
 * it, a shot to reorder it, and the edge of a shot or cue to change its
 * length; these snap to what is near. What is picked together moves together.
 * The in and out points on the ruler set the part that plays.
 * Ctrl and the wheel zooms, and it scrolls both ways. Lanes can be
 * muted, locked, and dragged by their names into another order. A right
 * click asks for the menu of whatever is under it.
 */

export type Selection = { kind: 'key' | 'cue' | 'shot'; index: number } | { kind: 'lane'; id: string; index: -1 }
  /** Several shots, or several keys and cues. */
  | { kind: 'many'; items: TrackItems; index: -1 } | null;

/** The shots, keys and cues that are picked. */
export function pickedItems(selection: Selection): TrackItems {
  if (selection?.kind === 'many') return selection.items;
  return {
    shots: selection?.kind === 'shot' ? [selection.index] : [],
    keys: selection?.kind === 'key' ? [selection.index] : [],
    cues: selection?.kind === 'cue' ? [selection.index] : [],
  };
}

export function selectItems(items: TrackItems): Selection {
  const count = items.shots.length + items.keys.length + items.cues.length;
  if (count > 1) return { kind: 'many', items, index: -1 };
  if (items.shots.length) return { kind: 'shot', index: items.shots[0] };
  if (items.keys.length) return { kind: 'key', index: items.keys[0] };
  return items.cues.length ? { kind: 'cue', index: items.cues[0] } : null;
}

type ItemKind = 'key' | 'cue' | 'shot';
const LIST: Record<ItemKind, keyof TrackItems> = { key: 'keys', cue: 'cues', shot: 'shots' };

/** Pick one more, or drop it when it is picked. Shots are not picked together with keys and cues. */
function toggleItem(selection: Selection, kind: ItemKind, index: number): Selection {
  const was = pickedItems(selection);
  const items: TrackItems = kind === 'shot' ? { shots: was.shots, keys: [], cues: [] } : { ...was, shots: [] };
  const list = items[LIST[kind]];
  return selectItems({ ...items, [LIST[kind]]: list.includes(index) ? list.filter((i) => i !== index) : [...list, index] });
}

const adding = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): boolean => e.ctrlKey || e.metaKey || e.shiftKey;

/** What a right click was on, and the time under it. */
export type MenuTarget =
  | { kind: 'key'; index: number }
  | { kind: 'cue'; index: number }
  | { kind: 'shot'; index: number; t: number }
  | { kind: 'laneName'; lane: CueLane }
  | { kind: 'lane'; lane: CueLane; t: number }
  | { kind: 'camera'; t: number }
  | { kind: 'ruler'; t: number }
  | { kind: 'rest'; t: number };

export const shotTitle = (shot: ShotRange): string => shot.name ?? `Shot ${shot.index + 1}`;

/** Width of the lane names (also in machinima.scss). */
const GUTTER = 176;
const PAD = 14;
/** Room after the end, for the last cue's label and for dragging past it. */
const PAD_END = 96;
/** Pixels a second at the closest zoom, and the widest the timeline gets. */
const MAX_PPS = 400;
const MAX_WIDTH = 16000;
const ZOOM_STEP = 1.5;
/** The time shown when the track has next to no length yet. */
const EMPTY_SPAN = 10;
const CUE_ROW = 26;
const RULER = 26;
/** Within this many pixels of the side, a drag scrolls the timeline. */
const EDGE = 28;
/** Within this many pixels, a drag snaps to a point. */
const SNAP = 8;
/** An animation cue narrower than this has no edge to drag; zoom in, or type its length. */
const MIN_EDGE_WIDTH = 18;
/** How far before a cut to look, to see the shot it ends. */
const BEFORE_CUT = 0.0004;

const TICK_STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120];

export function timecode(seconds: number, frames = false): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  const whole = Math.floor(rest);
  const frac = Math.floor((rest - whole) * 100);
  const mm = String(m).padStart(2, '0');
  const ss = String(whole).padStart(2, '0');
  return frames ? `${mm}:${ss}.${String(frac).padStart(2, '0')}` : `${mm}:${ss}`;
}

const CUE_LABEL: Record<MachinimaCue['type'], string> = {
  walkTo: 'Walk', move: 'Move', anim: 'Anim', flourish: 'Flourish', face: 'Face',
  timeScale: 'Speed', fade: 'Fade', letterbox: 'Bars', filter: 'Filter', focus: 'Focus', lookAtTag: 'Look',
  script: 'Script', cast: 'Cast', attack: 'Attack', use: 'Use', conversation: 'Scene',
};

const LANE_NAME: Record<Exclude<CueLane['kind'], 'actor'>, string> = { look: 'Aim and focus', picture: 'Picture', scene: 'Scene' };

/** About how wide a cue draws, to keep cues in a lane from covering each other. */
const cueWidth = (label: string, detail: string) => 20 + label.length * 6.4 + (detail ? 5 + Math.min(150, detail.length * 6.1) : 0);

/** The narrowest an animation cue draws, so a short one can still be picked up. */
const MIN_TIMED_WIDTH = 10;

/** What a lane is called, and what its tooltip adds. A cast member goes by its own name. */
export function laneTitle(lane: CueLane, track: MachinimaTrack | null, names: ReadonlyArray<{ tag: string; name: string }>): { name: string; title: string } {
  if (lane.kind !== 'actor') return { name: LANE_NAME[lane.kind], title: LANE_NAME[lane.kind] };
  const tag = lane.tag ?? 'pc';
  const actor = KotOR.findActor(track, tag);
  if (actor) return { name: actor.name, title: `${actor.name}, played by ${tagName(actor.tag, names).title}` };
  return tagName(tag, names);
}

function tagName(tag: string, names: ReadonlyArray<{ tag: string; name: string }>): { name: string; title: string } {
  const [, base, nth] = /^(.*?)(#\d+)?$/.exec(tag)!;
  const known = names.find((n) => n.tag.toLowerCase() === base.toLowerCase())?.name;
  if (known) return { name: nth ? `${known} ${nth}` : known, title: `${known} (${tag})` };
  return { name: tag === 'pc' ? 'Your character' : tag, title: tag };
}

interface TimelineProps {
  track: MachinimaTrack | null;
  time: number;
  duration: number;
  selection: Selection;
  locked: boolean;
  /** Names for the tags in this area, for the actor lanes. */
  names: ReadonlyArray<{ tag: string; name: string }>;
  onSelect: (selection: Selection) => void;
  onScrub: (t: number) => void;
  /** Give a key a new time. Edits with the same `drag` undo as one, here and below. */
  onRetime: (index: number, t: number, drag: number) => void;
  /** Give a cue a new time. Returns its index afterwards. */
  onRetimeCue: (index: number, t: number, drag: number) => number;
  /** Give a cue a new length, in seconds. */
  onCueLength: (index: number, seconds: number, drag: number) => void;
  /** Give a shot a new length; `cameraOnly` leaves the cues where they are, here and below. */
  onShotLength: (index: number, seconds: number, drag: number, cameraOnly: boolean) => void;
  /** Take `by` seconds off the front of a shot (or add them). */
  onTrimStart: (index: number, by: number, cameraOnly: boolean) => void;
  /** Put shots together after `to` of the others. */
  onMoveShots: (moved: number[], to: number, cameraOnly: boolean) => void;
  /** Move keys and cues by `by` seconds. Returns where they are in the lists afterwards. */
  onMoveItems: (items: TrackItems, by: number, drag: number) => TrackItems;
  /** The part that plays, or null for all of it. */
  range: { start: number; end: number } | null;
  onRange: (point: 'in' | 'out', t: number, drag: number) => void;
  /** Drags snap; Ctrl while dragging does the other. */
  snapping: boolean;
  onSnapping: (on: boolean) => void;
  onSetLane: (id: string, patch: { muted?: boolean; locked?: boolean }) => void;
  /** Put a lane at `index` among the cue lanes. */
  onMoveLane: (id: string, index: number, drag: number) => void;
  onAddActor: () => void;
  onMenu: (target: MenuTarget, x: number, y: number) => void;
}

interface Drag {
  kind: 'scrub' | 'box' | 'key' | 'cue' | 'group' | 'cueEnd' | 'shot' | 'shotStart' | 'shotEnd' | 'in' | 'out';
  index: number;
  id: number;
  startX: number;
  startY: number;
  moved: boolean;
  min: number;
  max: number;
  /** Seconds from the time being dragged to where it was picked up. */
  grab: number;
  /** The scale when the drag began: it stays put while the track's length changes. */
  pps: number;
  /** Times to snap to: what does not move along. */
  points: number[];
  /** Alt is held: a shot's cues stay where they are. */
  cameraOnly: boolean;
  /** The shot's place when the drag began. */
  shot?: ShotRange;
  /** For a drag that changes the track once let go: the time it is at. */
  at?: number;
  /** For shots being moved: how many of the others they would go after. */
  to?: number;
  /** What a click here picks, and whether it adds to what is picked. */
  item?: { kind: ItemKind; add: boolean };
  /** What moves, as it was when the drag began. */
  items?: TrackItems;
  /** The time of the key or cue held, when the drag began, and how long the cue lasts. */
  origin?: number;
  length?: number;
  /** For a box: the corner it began at, in the content, and what was picked before. */
  corner?: { x: number; y: number };
  before?: TrackItems;
}

/** The line at what is being dragged, with its time or length. */
interface Guide { t: number; text: string; snapped: boolean }

let nextDrag = 1;

export const Timeline: React.FC<TimelineProps> = ({ track, time, duration, selection, locked, names, range, onRange, snapping, onSnapping, onSelect, onScrub, onRetime, onRetimeCue, onCueLength, onShotLength, onTrimStart, onMoveShots, onMoveItems, onSetLane, onMoveLane, onAddActor, onMenu }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  /** The playhead layer: over the lanes, moved along with their scroll. */
  const overRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(600);
  /** Pixels a second, or null to fit the whole track. */
  const [zoom, setZoom] = useState<number | null>(null);
  const [hoverT, setHoverT] = useState<number | null>(null);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [, redraw] = useState(0);
  const drag = useRef<Drag | null>(null);
  /** A lane held by its name, to move it up or down. */
  const laneDrag = useRef<{ laneId: string; id: number; startY: number; moved: boolean } | null>(null);
  /** After a zoom: the time to keep at this many pixels from the lanes' left side. */
  const anchor = useRef<{ t: number; px: number } | null>(null);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setView(Math.max(160, el.clientWidth - GUTTER));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const keys = track?.cameraKeys ?? [];
  const cues = track?.cues ?? [];
  const span = duration >= 1 ? duration : EMPTY_SPAN;
  const fitPps = (view - PAD - PAD_END) / span;
  const maxPps = Math.max(fitPps, Math.min(MAX_PPS, (MAX_WIDTH - PAD - PAD_END) / span));
  const pps = drag.current?.pps ?? Math.max(fitPps, Math.min(maxPps, zoom ?? fitPps));
  const zoomed = pps > fitPps * 1.001;
  const x = (t: number) => PAD + t * pps;
  /** Seconds each cue lasts, by cue index (undefined for one with no set length). */
  const lengths = cues.map((cue) => KotOR.Machinima.cueSeconds(cue));
  // A cue can run past the end of the take; leave room to show all of it.
  const lastEnd = cues.reduce((end, cue, i) => Math.max(end, cue.t + (lengths[i] ?? 0)), 0);
  const width = Math.max(view, Math.ceil(x(span) + PAD_END), Math.ceil(x(lastEnd) + PAD));
  /** The time under a pointer; it can be past the end, or before the start. */
  const rawT = (clientX: number) => {
    const el = scrollRef.current!;
    return (clientX - el.getBoundingClientRect().left - GUTTER + el.scrollLeft - PAD) / pps;
  };
  const tAt = (clientX: number) => Math.max(0, rawT(clientX));

  // Keys are edited in place, so this is worked out on every render (it is cheap).
  const shots = KotOR.shotRanges(track);
  /** Nothing goes past the end of the take, once it has one. */
  const end = keys.length || track?.duration ? duration : Infinity;

  const ticks = useMemo(() => {
    const step = TICK_STEPS.find((s) => s * pps >= 64) ?? TICK_STEPS[TICK_STEPS.length - 1];
    const minor = step / (step >= 1 && step % 5 === 0 ? 5 : 4);
    const out: React.ReactNode[] = [];
    const count = Math.floor(span / minor + 1e-6);
    for (let i = 0; i <= count; i++) {
      const t = i * minor;
      const major = Math.abs(t / step - Math.round(t / step)) < 1e-6;
      out.push(
        <span key={i} className={`mtl-tick ${major ? 'major' : 'minor'}`} style={{ left: PAD + t * pps }}>
          {major && <span className="mtl-tick-label">{step < 1 ? t.toFixed(step < 0.5 ? 2 : 1) : timecode(t)}</span>}
        </span>,
      );
    }
    return out;
  }, [pps, span]);

  // --- zoom and scroll --------------------------------------------------------

  /** Zoom by a factor, keeping the time at `px` (from the lanes' left side) where it is. */
  const zoomBy = (factor: number, px = view / 2) => {
    const el = scrollRef.current;
    if (!el || drag.current) return;
    const next = Math.max(fitPps, Math.min(maxPps, pps * factor));
    anchor.current = { t: (el.scrollLeft + px - PAD) / pps, px };
    setZoom(next <= fitPps * 1.001 ? null : next);
  };
  useLayoutEffect(() => {
    const at = anchor.current;
    anchor.current = null;
    if (at && scrollRef.current) scrollRef.current.scrollLeft = x(at.t) - at.px;
  }, [pps]);

  const zoomRef = useRef(zoomBy);
  zoomRef.current = zoomBy;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // Never the game's (it would change the fly speed).
      e.stopPropagation();
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const px = Math.max(0, e.clientX - el.getBoundingClientRect().left - GUTTER);
      zoomRef.current(Math.pow(1.0018, -e.deltaY), px);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // Keep the playhead in sight as it moves.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || drag.current) return;
    const px = x(Math.min(time, span)) - el.scrollLeft;
    if (px < 0 || px > view - 8) el.scrollLeft = x(Math.min(time, span)) - view * 0.12;
  }, [time]);

  // Bring a newly picked cue's lane into sight (a cue just added may be on one below).
  useEffect(() => {
    const el = scrollRef.current;
    const cue = selection?.kind === 'cue' && !drag.current ? el?.querySelector('.mtl-cue.is-selected') : null;
    if (!el || !cue) return;
    const box = el.getBoundingClientRect();
    const at = cue.getBoundingClientRect();
    if (at.bottom > box.top + el.clientHeight - 6) el.scrollTop += at.bottom - (box.top + el.clientHeight) + 6;
    else if (at.top < box.top + RULER + 6) el.scrollTop -= box.top + RULER + 6 - at.top;
  }, [selection?.kind, selection?.index]);

  // --- dragging ---------------------------------------------------------------

  /** Times worth snapping to: the playhead, the cuts, the keys, and where cues start and end. */
  const snapPoints = (skip: Partial<TrackItems> = {}): number[] => [
    0, time, ...shots.map((s) => s.end), ...(duration >= 1 ? [duration] : []), ...(range ? [range.start, range.end] : []),
    ...KotOR.shownKeys(track).filter((i) => !skip.keys?.includes(i)).map((i) => keys[i].t),
    ...cues.flatMap((cue, i) => (skip.cues?.includes(i) ? [] : lengths[i] ? [cue.t, cue.t + lengths[i]!] : [cue.t])),
  ];

  /** `t` moved to the nearest point, or to a hundredth of a second. */
  const snap = (d: Drag, t: number, off: boolean): { t: number; snapped: boolean } => {
    const near = off ? undefined : KotOR.snapPoint(t, d.points, SNAP / pps);
    return near === undefined ? { t: Math.round(t * 100) / 100, snapped: false } : { t: near, snapped: true };
  };

  const isPicked = (kind: ItemKind, index: number) => pickedItems(selection)[LIST[kind]].includes(index);

  /** Pick what the box touches, but nothing on a locked lane. */
  const pickBox = (d: Drag, clientX: number, clientY: number) => {
    const content = contentRef.current!.getBoundingClientRect();
    const at = { x: Math.max(GUTTER, clientX - content.left), y: Math.max(RULER, clientY - content.top) };
    const left = Math.min(at.x, d.corner!.x), top = Math.min(at.y, d.corner!.y);
    const width = Math.abs(at.x - d.corner!.x), height = Math.abs(at.y - d.corner!.y);
    setBox({ left, top, width, height });
    const touched = (kind: string): number[] => [...contentRef.current!.querySelectorAll<HTMLElement>(`[data-${kind}]`)].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.right - content.left >= left && r.left - content.left <= left + width
        && r.bottom - content.top >= top && r.top - content.top <= top + height;
    }).map((el) => Number(el.dataset[kind]));
    const merge = (a: number[], b: number[]) => [...new Set([...a, ...b])];
    onSelect(selectItems({
      shots: [],
      keys: merge(d.before!.keys, touched('key')),
      cues: merge(d.before!.cues, touched('cue').filter((i) => !KotOR.isLaneLocked(track, KotOR.cueLaneId(cues[i])))),
    }));
  };

  // Scrub from the ruler; pick with a box from the lanes; move and resize from keys, cues and shots.
  useEffect(() => {
    const moveLane = (e: PointerEvent) => {
      const held = laneDrag.current!;
      const el = scrollRef.current;
      if (!el || (!held.moved && Math.abs(e.clientY - held.startY) < 5)) return;
      held.moved = true;
      const box = el.getBoundingClientRect();
      if (e.clientY > box.top + el.clientHeight - 16) el.scrollTop += 8;
      else if (e.clientY < box.top + RULER + 16) el.scrollTop -= 8;
      // It goes after every other lane whose middle is above the pointer.
      let to = 0;
      el.querySelectorAll<HTMLElement>('.mtl-row[data-lane]').forEach((row) => {
        const at = row.getBoundingClientRect();
        if (row.dataset.lane !== held.laneId && at.top + at.height / 2 < e.clientY) to++;
      });
      if (lanes.findIndex(({ lane }) => lane.id === held.laneId) !== to) onMoveLane(held.laneId, to, held.id);
      else redraw((n) => n + 1);
    };
    const move = (e: PointerEvent) => {
      if (laneDrag.current) { moveLane(e); return; }
      const d = drag.current;
      const el = scrollRef.current;
      if (!d || !el) return;
      if (d.kind !== 'scrub' && !d.moved && Math.abs(e.clientX - d.startX) < 3 && (d.kind !== 'box' || Math.abs(e.clientY - d.startY) < 3)) return;
      // Held with Ctrl or Shift, but it was not a click: it is moved on its own unless it was picked.
      if (!d.moved && d.item?.add && !isPicked(d.item.kind, d.index)) onSelect({ kind: d.item.kind, index: d.index });
      d.moved = true;
      const box = el.getBoundingClientRect();
      const right = box.left + el.clientWidth;
      if (e.clientX > right - EDGE) el.scrollLeft += 12;
      else if (e.clientX < box.left + GUTTER + EDGE) el.scrollLeft -= 12;
      if (d.kind === 'scrub') { onScrub(Math.min(span, tAt(e.clientX))); return; }
      if (d.kind === 'box') {
        if (e.clientY > box.top + el.clientHeight - 16) el.scrollTop += 8;
        else if (e.clientY < box.top + RULER + 8) el.scrollTop -= 8;
        pickBox(d, e.clientX, e.clientY);
        return;
      }
      // Ctrl does the other of what the magnet is set to.
      const loose = snapping === (e.ctrlKey || e.metaKey);
      const within = (t: number) => Math.max(d.min, Math.min(d.max, t));
      const raw = rawT(e.clientX) - d.grab;
      d.cameraOnly = e.altKey;

      if (d.kind === 'shot') {
        d.at = raw;
        // They go after every other shot whose middle is before the pointer.
        d.to = shots.filter((s) => !d.items!.shots.includes(s.index) && (s.start + s.end) / 2 < rawT(e.clientX)).length;
        redraw((n) => n + 1);
        return;
      }

      let { t, snapped } = snap(d, within(raw), loose);
      if ((d.kind === 'cue' || d.kind === 'group') && !loose && d.length) {
        // Its end snaps too, when that is nearer.
        const length = d.length;
        const end = snap(d, within(raw) + length, false);
        if (end.snapped && (!snapped || Math.abs(end.t - length - raw) < Math.abs(t - raw))) { t = end.t - length; snapped = true; }
      }
      const kept = within(t);
      snapped = snapped && kept === t;
      t = Math.round(kept * 1000) / 1000;

      if (d.kind === 'key') {
        onRetime(d.index, t, d.id);
        onScrub(KotOR.keyViewTime(track!, d.index));
        setGuide({ t, snapped, text: `${t.toFixed(2)} s` });
      } else if (d.kind === 'cue') {
        d.index = onRetimeCue(d.index, t, d.id);
        onScrub(t);
        setGuide({ t, snapped, text: `${t.toFixed(2)} s` });
      } else if (d.kind === 'group') {
        const after = onMoveItems(d.items!, t - d.origin!, d.id);
        const list = LIST[d.item!.kind];
        const now = after[list][d.items![list].indexOf(d.index)];
        onScrub(d.item!.kind === 'key' ? KotOR.keyViewTime(track!, now) : t);
        setGuide({ t, snapped, text: `${t.toFixed(2)} s` });
      } else if (d.kind === 'in' || d.kind === 'out') {
        onRange(d.kind, t, d.id);
        // The last picture it plays.
        onScrub(d.kind === 'out' && t < duration ? t - BEFORE_CUT : t);
        setGuide({ t, snapped, text: `${d.kind === 'in' ? 'In' : 'Out'} ${t.toFixed(2)} s` });
      } else if (d.kind === 'cueEnd') {
        const seconds = t - cues[d.index].t;
        onCueLength(d.index, seconds, d.id);
        setGuide({ t, snapped, text: `${seconds.toFixed(2)} s long` });
      } else if (d.kind === 'shotEnd') {
        const seconds = t - d.shot!.start;
        onShotLength(d.index, seconds, d.id, d.cameraOnly);
        // Its last picture.
        onScrub(d.index < shots.length - 1 ? t - BEFORE_CUT : t);
        setGuide({ t, snapped, text: `${seconds.toFixed(2)} s long` });
      } else {
        // The rest moves up once it is let go; until then the edge follows the pointer.
        d.at = t;
        onScrub(Math.max(d.shot!.start, t));
        setGuide({ t, snapped, text: `${(d.shot!.end - t).toFixed(2)} s long` });
      }
    };
    const up = (e: PointerEvent) => {
      if (laneDrag.current) { laneDrag.current = null; redraw((n) => n + 1); return; }
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      setGuide(null);
      setBox(null);
      const dropped = d.moved && e.type !== 'pointercancel';
      if (!d.moved && d.item) {
        // A click: pick it, or pick it as well, or drop it.
        if (d.item.add) onSelect(toggleItem(selection, d.item.kind, d.index));
        else {
          onSelect({ kind: d.item.kind, index: d.index });
          onScrub(d.item.kind === 'shot' ? Math.min(span, tAt(e.clientX)) : d.item.kind === 'key' ? KotOR.keyViewTime(track!, d.index) : cues[d.index].t);
        }
      } else if (d.kind === 'box') {
        if (!d.moved && !adding(e)) { onSelect(null); onScrub(Math.min(span, tAt(e.clientX))); }
      } else if (d.kind === 'shot') {
        if (dropped && d.to !== undefined && !staysPut(d)) onMoveShots(d.items!.shots, d.to, d.cameraOnly);
      } else if (d.kind === 'shotStart') {
        if (dropped && d.at !== undefined && d.at !== d.shot!.start) onTrimStart(d.index, d.at - d.shot!.start, d.cameraOnly);
      } else if (d.kind === 'key' && keys[d.index]) onScrub(KotOR.keyViewTime(track!, d.index));
      // Fit the track's new length, now that the scale may change.
      redraw((n) => n + 1);
    };
    // Alt means something in a drag: it must not open the browser's menu.
    const alt = (e: KeyboardEvent) => { if (e.key === 'Alt' && drag.current) e.preventDefault(); };
    window.addEventListener('keydown', alt);
    window.addEventListener('keyup', alt);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('keydown', alt);
      window.removeEventListener('keyup', alt);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  });

  const hold = (e: React.PointerEvent, d: Pick<Drag, 'kind' | 'index' | 'min' | 'max' | 'grab'> & Partial<Drag>) => {
    drag.current = { id: nextDrag++, startX: e.clientX, startY: e.clientY, moved: false, pps, points: [], cameraOnly: false, ...d };
  };

  /** Would the shots held go back to where they are? */
  const staysPut = (d: Drag) => KotOR.shotOrder(shots.length, d.items!.shots, d.to!).every((was, i) => was === i);

  /** Press on a key, cue or shot. One of several picked keeps the rest until it is let go. */
  const press = (e: React.PointerEvent, kind: ItemKind, index: number): { item: Drag['item']; items: TrackItems } => {
    e.stopPropagation();
    e.preventDefault();
    const add = adding(e);
    const picked = isPicked(kind, index);
    if (!add && !picked) onSelect({ kind, index });
    const alone: TrackItems = { shots: [], keys: [], cues: [], [LIST[kind]]: [index] };
    return { item: { kind, add }, items: picked ? pickedItems(selection) : alone };
  };
  /** A press on something that cannot be dragged now only picks it. */
  const pickOnly = (e: React.PointerEvent, kind: ItemKind, index: number) => onSelect(adding(e) ? toggleItem(selection, kind, index) : { kind, index });

  /** Hold several keys and cues, by the one at `origin`. */
  const holdGroup = (e: React.PointerEvent, index: number, item: Drag['item'], items: TrackItems, origin: number, length?: number) => {
    const { min, max } = KotOR.moveLimits(track!, items);
    hold(e, { kind: 'group', index, item, items, origin, length, points: snapPoints(items), grab: rawT(e.clientX) - origin, min: origin + min, max: origin + max });
  };

  /** Hold one of the points that set the part to play. */
  const startRange = (e: React.PointerEvent, point: 'in' | 'out') => {
    if (e.button !== 0 || locked || !range) return;
    e.stopPropagation();
    e.preventDefault();
    const at = point === 'in' ? range.start : range.end;
    hold(e, {
      kind: point, index: -1, points: snapPoints().filter((t) => t !== at), grab: rawT(e.clientX) - at,
      min: point === 'in' ? 0 : range.start + KotOR.MIN_RANGE_SECONDS, max: point === 'in' ? range.end - KotOR.MIN_RANGE_SECONDS : duration,
    });
  };

  /** Press on an empty part of a lane: a box when dragged, else the playhead goes there. */
  const startBox = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (locked || !track || e.button !== 0) return;
    e.preventDefault();
    const content = contentRef.current!.getBoundingClientRect();
    hold(e, {
      kind: 'box', index: -1, min: 0, max: span, grab: 0, corner: { x: e.clientX - content.left, y: e.clientY - content.top },
      before: adding(e) ? { ...pickedItems(selection), shots: [] } : { shots: [], keys: [], cues: [] },
    });
  };

  /** Hold a shot, to move it among the others. The only one just moves the playhead. */
  const startShot = (e: React.PointerEvent, index: number) => {
    if (shots.length < 2) { startScrub(e, index); return; }
    if (e.button !== 0) return;
    const { item, items } = press(e, 'shot', index);
    if (locked) { pickOnly(e, 'shot', index); return; }
    hold(e, { kind: 'shot', index, item, items, shot: shots[index], min: 0, max: Infinity, grab: rawT(e.clientX) - shots[index].start });
  };

  /** Hold one end of a shot, to change its length. */
  const startTrim = (e: React.PointerEvent, shot: ShotRange, kind: 'shotStart' | 'shotEnd') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect({ kind: 'shot', index: shot.index });
    if (locked) return;
    const at = kind === 'shotStart' ? shot.start : shot.end;
    // What comes after the end moves along with it, so there is no snapping to that.
    const points = snapPoints().filter((t) => kind === 'shotStart' || t < shot.end - 1e-6 || t === time);
    hold(e, {
      kind, index: shot.index, shot, points, grab: rawT(e.clientX) - at,
      min: kind === 'shotStart' ? -Infinity : shot.start + KotOR.MIN_SHOT_SECONDS,
      max: kind === 'shotStart' ? shot.end - KotOR.MIN_SHOT_SECONDS : Infinity,
    });
  };

  /** Hold the end of a cue, to change its length. */
  const startCueEnd = (e: React.PointerEvent, index: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect({ kind: 'cue', index });
    if (locked) return;
    const cue = cues[index];
    const points = snapPoints({ cues: [index] });
    // An animation's own length is where most of them should end.
    const natural = cue.type === 'anim' ? KotOR.Machinima.animCueSeconds({ ...cue, duration: undefined }) : undefined;
    if (natural) points.push(cue.t + natural);
    hold(e, { kind: 'cueEnd', index, points, grab: rawT(e.clientX) - cue.t - (lengths[index] ?? 0), min: cue.t + (cue.type === 'anim' ? 0.1 : 0), max: Infinity });
  };

  /** Move the playhead from here, picking the shot pressed on (or nothing). */
  const startScrub = (e: React.PointerEvent, shot?: number) => {
    e.stopPropagation();
    if (locked || !track || e.button !== 0) return;
    e.preventDefault();
    hold(e, { kind: 'scrub', index: -1, min: 0, max: span, grab: 0 });
    onSelect(shot === undefined ? null : { kind: 'shot', index: shot });
    onScrub(Math.min(span, tAt(e.clientX)));
  };

  const startKey = (e: React.PointerEvent, index: number) => {
    if (e.button !== 0) return;
    const { item, items } = press(e, 'key', index);
    if (locked) { pickOnly(e, 'key', index); return; }
    if (items.keys.length + items.cues.length > 1) { holdGroup(e, index, item, items, keys[index].t); return; }
    // Between its neighbours, inside its shot.
    const shot = KotOR.shotOfKey(shots, index)!;
    const prev = index > shot.first ? keys[index - 1] : undefined;
    const next = index < shot.last ? keys[index + 1] : undefined;
    hold(e, {
      kind: 'key', index, item, grab: 0, points: snapPoints({ keys: [index] }),
      min: Math.max(shot.start, prev ? prev.t + (prev.t === keys[index].t ? 0 : 0.05) : 0),
      max: Math.min(shot.end, next ? next.t - (next.t === keys[index].t ? 0 : 0.05) : shot.end),
    });
  };

  const startCue = (e: React.PointerEvent, index: number) => {
    if (e.button !== 0) return;
    const { item, items } = press(e, 'cue', index);
    if (locked) { pickOnly(e, 'cue', index); return; }
    // A locked lane's cue is only picked, and the playhead goes to it.
    if (KotOR.isLaneLocked(track, KotOR.cueLaneId(cues[index]))) { pickOnly(e, 'cue', index); if (!adding(e)) onScrub(cues[index].t); return; }
    if (items.keys.length + items.cues.length > 1) { holdGroup(e, index, item, items, cues[index].t, lengths[index]); return; }
    // A cue past the end of the take would never run.
    const max = end === Infinity ? span * 4 : end;
    hold(e, { kind: 'cue', index, item, length: lengths[index], points: snapPoints({ cues: [index] }), grab: rawT(e.clientX) - cues[index].t, min: 0, max: Math.max(max, cues[index].t) });
  };

  /** Enter or Space on a focused key, cue or shot (a click with no pointer). */
  const pick = (e: React.MouseEvent, kind: 'key' | 'cue' | 'shot', index: number, t: number) => {
    if (e.detail !== 0) return;
    if (adding(e)) { onSelect(toggleItem(selection, kind, index)); return; }
    onSelect({ kind, index });
    if (!locked) onScrub(t);
  };

  /** Never the browser's menu here; ours unless a preview runs. */
  const menuAt = (e: React.MouseEvent, target: MenuTarget) => {
    e.preventDefault();
    e.stopPropagation();
    if (!locked) onMenu(target, e.clientX, e.clientY);
  };
  /** The time a new item goes at. */
  const menuT = (e: React.MouseEvent) => Math.min(end, Math.round(tAt(e.clientX) * 100) / 100);

  const onHover = (e: React.PointerEvent) => { if (track) setHoverT(tAt(e.clientX)); };

  // --- lanes ------------------------------------------------------------------

  const lanes = KotOR.cueLanes(cues, track).map((lane) => {
    const items = lane.cues.map((index) => {
      const cue = cues[index];
      const label = CUE_LABEL[cue.type];
      const detail = KotOR.cueSummary(cue, lane.kind === 'actor');
      const seconds = lengths[index];
      const bar = (seconds ?? 0) * pps;
      // An animation is cut to its length, so they fit end to end; other cues always show what they are.
      const clipped = cue.type === 'anim' && seconds !== undefined;
      return { index, cue, label, detail, seconds, bar, clipped, start: x(cue.t), width: clipped ? Math.max(MIN_TIMED_WIDTH, bar) : Math.max(cueWidth(label, detail) + 4, bar) };
    });
    const rows = KotOR.stackRows(items, -1); // end to end stays on one row
    return { lane, items, rows, height: Math.max(1, ...rows.map((r) => r + 1)) * CUE_ROW + 8 };
  });

  const startLane = (e: React.PointerEvent, laneId: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).focus();
    onSelect({ kind: 'lane', id: laneId, index: -1 });
    if (!locked) laneDrag.current = { laneId, id: nextDrag++, startY: e.clientY, moved: false };
  };

  const laneKeys = (e: React.KeyboardEvent, laneId: string, at: number) => {
    const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!step || !e.altKey || locked) return;
    e.preventDefault();
    const to = at + step;
    if (to >= 0 && to < lanes.length) onMoveLane(laneId, to, nextDrag++);
  };

  const held = drag.current?.moved ? drag.current : null;
  /** Where held shots would go: the cut they would be put at. */
  const dropAt = held?.kind === 'shot' && held.to !== undefined && !staysPut(held)
    ? (shots.filter((s) => !held.items!.shots.includes(s.index))[held.to - 1]?.end ?? 0) : null;

  const gameCamera = track?.camera === 'game';
  const cameraHint = !track ? 'No track loaded'
    : gameCamera ? 'Filmed by the game\u2019s own camera'
    : 'No shots yet. Frame one with the fly camera (F8), then press Shot.';

  return (
    <div className={`mtl${locked ? ' is-locked' : ''}`}>
      <div className="mtl-scroll" ref={scrollRef}
        onScroll={(e) => { if (overRef.current) overRef.current.style.transform = `translateX(${-e.currentTarget.scrollLeft}px)`; }}>
        <div className="mtl-content" ref={contentRef} style={{ width: GUTTER + width }} onPointerLeave={() => setHoverT(null)}>
          <div className="mtl-row is-ruler">
            <div className="mtl-corner">
              <IconButton className="mtl-snap" active={snapping} title={snapping ? 'Snapping is on: drags stop at the playhead, cuts, keys and cues (hold Ctrl to move freely)' : 'Snapping is off (hold Ctrl while dragging to snap)'}
                onClick={() => onSnapping(!snapping)}><IconMagnet size={13} /></IconButton>
              <IconButton title="Zoom out (Ctrl + wheel)" onClick={() => zoomBy(1 / ZOOM_STEP)} disabled={!zoomed}><IconMinus size={12} /></IconButton>
              <button type="button" className="mbtn mbtn-ghost mbtn-sm" title="Show the whole track" onClick={() => setZoom(null)} disabled={!zoomed}>Fit</button>
              <IconButton title="Zoom in (Ctrl + wheel)" onClick={() => zoomBy(ZOOM_STEP)} disabled={!track || pps >= maxPps * 0.999}><IconPlus size={12} /></IconButton>
            </div>
            <div className="mtl-ruler" onPointerDown={(e) => startScrub(e)} onPointerMove={onHover} onContextMenu={(e) => menuAt(e, { kind: 'ruler', t: menuT(e) })}>
              {range && <span className="mtl-range" style={{ left: x(range.start), width: (range.end - range.start) * pps }} />}
              {ticks}
              {range && !locked && (['in', 'out'] as const).map((point) => (
                <span key={point} className={`mtl-point is-${point}`} style={{ left: x(point === 'in' ? range.start : range.end) }}
                  title={point === 'in' ? 'In point: previews and takes start here. Drag to move it' : 'Out point: previews and takes end here. Drag to move it'}
                  onPointerDown={(e) => startRange(e, point)} />
              ))}
            </div>
          </div>

          <div className="mtl-row">
            <div className="mtl-label"><span className="mtl-swatch is-camera" /><span className="mtl-name">Camera</span>
              {!gameCamera && <em>{shots.length} shot{shots.length === 1 ? '' : 's'}</em>}
            </div>
            <div className="mtl-lane is-camera" onPointerDown={startBox} onPointerMove={onHover} onContextMenu={(e) => menuAt(e, { kind: 'camera', t: menuT(e) })}>
              {!keys.length && <div className="mtl-empty" style={{ width: view }}>{cameraHint}</div>}
              {shots.map((shot) => {
                const moving = held?.kind === 'shot' && held.items!.shots.includes(shot.index);
                const trimming = held?.kind === 'shotStart' && held.index === shot.index;
                const start = held?.at === undefined ? shot.start : moving ? shot.start + held.at - held.shot!.start : trimming ? held.at : shot.start;
                const seconds = (trimming ? shot.end - start : shot.end - shot.start);
                const left = x(start);
                const w = Math.max(6, seconds * pps);
                const active = KotOR.shotAt(shots, time) === shot;
                const picked = isPicked('shot', shot.index);
                const title = `${shotTitle(shot)} \u00b7 ${seconds.toFixed(2)} s`;
                return (
                  <button type="button" key={shot.index} className={`mtl-clip${active ? ' is-active' : ''}${picked ? ' is-selected' : ''}${moving ? ' is-moving' : ''}${trimming ? ' is-trimming' : ''}`} style={{ left, width: w }}
                    title={title} aria-label={title} aria-pressed={picked}
                    onPointerDown={(e) => startShot(e, shot.index)}
                    onContextMenu={(e) => menuAt(e, { kind: 'shot', index: shot.index, t: menuT(e) })}
                    onClick={(e) => pick(e, 'shot', shot.index, shot.start)}>
                    {w > 44 && <span className="mtl-clip-label">{shotTitle(shot)}<em>{seconds.toFixed(1)}s</em></span>}
                    {!locked && w >= 20 && <span className="mtl-edge is-start" title="Drag to trim the start (Alt: leave the cues)" onPointerDown={(e) => startTrim(e, shot, 'shotStart')} />}
                    {!locked && <span className="mtl-edge is-end" title="Drag to change the length (Alt: leave the cues)" onPointerDown={(e) => startTrim(e, shot, 'shotEnd')} />}
                  </button>
                );
              })}
              {KotOR.shownKeys(track).map((i, n) => {
                const key = keys[i];
                // A held shot's keys are not drawn: they go along with it.
                const of = KotOR.shotOfKey(shots, i)?.index ?? -1;
                if (held?.kind === 'shot' ? held.items!.shots.includes(of) : held?.kind === 'shotStart' && of === held.index && key.t < held.at!) return null;
                const selected = isPicked('key', i);
                // Two keys on a cut are drawn one above the other.
                const isCutIn = i > 0 && Math.abs(key.t - keys[i - 1].t) <= 1e-6;
                const title = `Key ${n + 1} \u00b7 ${key.t.toFixed(2)}s \u00b7 ${key.ease ?? 'linear'} \u00b7 ${Math.round(key.fov ?? 55)}\u00b0`;
                return (
                  <button
                    type="button"
                    key={i}
                    data-key={i}
                    aria-pressed={selected}
                    className={`mtl-key ease-${key.ease ?? 'linear'}${selected ? ' is-selected' : ''}${isCutIn ? ' is-cut-in' : ''}`}
                    style={{ left: x(key.t) }}
                    title={title}
                    aria-label={title}
                    onPointerDown={(e) => startKey(e, i)}
                    onContextMenu={(e) => menuAt(e, { kind: 'key', index: i })}
                    onClick={(e) => pick(e, 'key', i, key.t)}
                  />
                );
              })}
              {shots.slice(1).map((shot) => <span key={`cut${shot.index}`} className="mtl-cut" style={{ left: x(shot.start) }} title="Cut" />)}
              {dropAt !== null && <span className="mtl-drop" style={{ left: x(dropAt) }} />}
            </div>
          </div>

          {lanes.map(({ lane, items, rows, height }, at) => {
            const { name, title } = laneTitle(lane, track, names);
            const picked = selection?.kind === 'lane' && selection.id === lane.id;
            const lifted = laneDrag.current?.moved && laneDrag.current.laneId === lane.id;
            return (
              <div key={lane.id} data-lane={lane.id} className={`mtl-row${lane.muted ? ' is-muted' : ''}${lane.locked ? ' is-lane-locked' : ''}${picked ? ' is-picked' : ''}${lifted ? ' is-held' : ''}`}>
                <div className="mtl-label" onContextMenu={(e) => menuAt(e, { kind: 'laneName', lane })}>
                  <button type="button" className="mtl-lane-name" title={`${title}. Drag to reorder (or Alt and the up and down arrows)`} aria-pressed={picked}
                    onPointerDown={(e) => startLane(e, lane.id)} onKeyDown={(e) => laneKeys(e, lane.id, at)}
                    onClick={(e) => { if (e.detail === 0) onSelect({ kind: 'lane', id: lane.id, index: -1 }); }}>
                    <span className={`mtl-swatch is-${lane.kind}`} /><span className="mtl-name">{name}</span><em>{items.length}</em>
                  </button>
                  <IconButton className="mtl-toggle" active={lane.muted} disabled={locked} title={lane.muted ? `Unmute ${name}` : `Mute ${name}: takes and previews skip its cues`}
                    onClick={() => onSetLane(lane.id, { muted: !lane.muted })}>{lane.muted ? <IconEyeOff size={12} /> : <IconEye size={12} />}</IconButton>
                  <IconButton className="mtl-toggle" active={lane.locked} disabled={locked} title={lane.locked ? `Unlock ${name}` : `Lock ${name}: its cues stay as they are`}
                    onClick={() => onSetLane(lane.id, { locked: !lane.locked })}>{lane.locked ? <IconLock size={12} /> : <IconUnlock size={12} />}</IconButton>
                </div>
                <div className="mtl-lane" style={{ height }} onPointerDown={startBox} onPointerMove={onHover} onContextMenu={(e) => menuAt(e, { kind: 'lane', lane, t: menuT(e) })}>
                  {items.map(({ index, cue, label, detail, seconds, bar, clipped, start, width: w }, n) => {
                    const selected = isPicked('cue', index);
                    const problems = KotOR.cueProblems(cue, track);
                    return (
                      <button
                        type="button"
                        key={index}
                        data-cue={index}
                        aria-pressed={selected}
                        className={`mtl-cue cue-${cue.type}${selected ? ' is-selected' : ''}${problems.length ? ' is-invalid' : ''}${clipped ? ' is-timed' : ''}`}
                        style={{ left: start, top: 5 + rows[n] * CUE_ROW, width: clipped ? w : undefined, minWidth: clipped ? undefined : bar }}
                        title={`${KotOR.CUE_INFO[cue.type].label} at ${cue.t.toFixed(2)} s${detail ? ` \u00b7 ${detail}` : ''}${seconds === undefined ? '' : ` \u00b7 lasts ${seconds.toFixed(2)} s`}${problems.length ? ` \u00b7 needs fixing: ${problems.join('; ')}` : ''}`}
                        onPointerDown={(e) => startCue(e, index)}
                        onContextMenu={(e) => menuAt(e, { kind: 'cue', index })}
                        onClick={(e) => pick(e, 'cue', index, cue.t)}
                      >
                        {!clipped && bar > 0 && <span className="mtl-cue-bar" style={{ width: bar }} />}
                        <span className="mtl-cue-name">{label}</span>
                        {detail && <span className="mtl-cue-detail">{detail}</span>}
                        {seconds !== undefined && !locked && !lane.locked && (!clipped || w >= MIN_EDGE_WIDTH)
                          && <span className="mtl-edge" style={{ left: Math.max(0, (clipped ? w : bar) - 8) }} title="Drag to change the length" onPointerDown={(e) => startCueEnd(e, index)} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div className="mtl-row is-rest">
            <div className="mtl-label">
              {track && <button type="button" className="mbtn mbtn-ghost mbtn-sm" disabled={locked} onClick={onAddActor} title="Add a named part to the cast, with its own lane"><IconPlus size={11} /> Add actor</button>}
            </div>
            <div className="mtl-lane" onPointerDown={startBox} onPointerMove={onHover} onContextMenu={(e) => menuAt(e, { kind: 'rest', t: menuT(e) })}>
              {track && !lanes.length && <div className="mtl-empty" style={{ width: view }}>No cues yet. Right-click here, or press Add, to make something happen in the scene.</div>}
            </div>
          </div>

          {box && <div className="mtl-box" style={box} />}
        </div>
      </div>

      <div className="mtl-over">
        <div className="mtl-over-content" ref={overRef} style={{ width }}>
          {range && <span className="mtl-outside" style={{ left: 0, width: x(range.start) }} />}
          {range && <span className="mtl-outside" style={{ left: x(range.end), right: 0 }} />}
          {duration >= 1 && <span className="mtl-end" style={{ left: x(duration) }} />}
          {guide && <span className={`mtl-guide${guide.snapped ? ' is-snapped' : ''}`} style={{ left: x(guide.t) }}><span>{guide.text}</span></span>}
          {hoverT !== null && !locked && !held && <span className="mtl-hover" style={{ left: x(Math.min(span, hoverT)) }}><span>{Math.min(span, hoverT).toFixed(2)}</span></span>}
          {track && (
            <span className="mtl-playhead" style={{ transform: `translateX(${x(Math.min(time, span))}px)` }}>
              <span className="mtl-playhead-head" />
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
