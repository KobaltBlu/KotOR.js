import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as KotOR from "@apps/game/KotOR";
import type { Clip, ClipTrack, ClipType, MachinimaSequence, SequenceItems, SequenceTrack, ShotRange } from "@apps/game/KotOR";
import { IconButton } from "./controls";
import { IconEye, IconEyeOff, IconLock, IconMagnet, IconMinus, IconPin, IconPlus, IconSpeaker, IconSpeakerOff, IconUnlock } from "./icons";
import { VolumeLine, Waveform, levelAt, useSounds } from "./SoundEditor";
import { NOTHING, itemCount, pick, pickTrack, pickTransition, toggle, type ItemKind, type Selection } from "./selection";

/**
 * The machinima timeline: a ruler, then the sequence's tracks from top to
 * bottom under one playhead. The camera's track has its shots end to end,
 * with their keys as diamonds; the others have clips, each as long as it
 * lasts, with its fades as slopes.
 *
 * Drag on the ruler to scrub, and on an empty part of a track to pick what a
 * box touches; Ctrl or Shift and a click picks one more. Drag a key or clip
 * to move it (a clip also up or down, to another track of its kind), a shot
 * to reorder it, and the ends of a shot or clip to trim it; these snap to what
 * is near. A transition is drawn over the start of the shot it leads into, and
 * its far edge sets how long it lasts. What is picked together moves together. The in and out points on
 * the ruler set the part that plays. Ctrl and the wheel zooms, and it scrolls
 * both ways. Tracks can be muted, locked, and dragged by their names into
 * another order. A right click asks for the menu of whatever is under it.
 */

const adding = (e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }): boolean => e.ctrlKey || e.metaKey || e.shiftKey;

/** What a right click was on, and the time under it. */
export type MenuTarget =
  | { kind: 'key' | 'trackName' | 'cut'; id: string }
  | { kind: 'shot' | 'track' | 'clip'; id: string; t: number }
  | { kind: 'ruler' | 'rest'; t: number };

export const shotTitle = (range: ShotRange): string => range.shot.name ?? `Shot ${range.index + 1}`;

/** Width of the track names (also in machinima.scss). */
const GUTTER = 176;
const PAD = 14;
/** Room after the end, for the last clip's label and for dragging past it. */
const PAD_END = 96;
/** Pixels a second at the closest zoom, and the widest the timeline gets. */
const MAX_PPS = 400;
const MAX_WIDTH = 16000;
const ZOOM_STEP = 1.5;
/** The time shown when the sequence has next to no length yet. */
const EMPTY_SPAN = 10;
const CLIP_ROW = 26;
/** Sounds are drawn higher, for their shape and volume line. */
const SOUND_ROW = 44;
const RULER = 26;
/** Within this many pixels of the side, a drag scrolls the timeline. */
const EDGE = 28;
/** Within this many pixels, a drag snaps to a point. */
const SNAP = 8;
/** A clip narrower than this has no edges to drag; zoom in, or type its length. */
const MIN_EDGE_WIDTH = 24;
/** How far before a cut to look, to see the shot it ends. */
const BEFORE_CUT = 0.0004;
/** A right click this many pixels from a cut is on the cut. */
const CUT_REACH = 7;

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

const CLIP_LABEL: Record<ClipType, string> = {
  title: 'Title', image: 'Image', bars: 'Bars', solid: 'Colour', filter: 'Filter', speed: 'Speed', sound: 'Sound', gameSound: 'Game sound', roomEcho: 'Room echo',
  walkTo: 'Walk', move: 'Move', anim: 'Anim', flourish: 'Flourish', face: 'Face',
  script: 'Script', cast: 'Cast', attack: 'Attack', use: 'Use', useItem: 'Item', conversation: 'Talk',
};

/** About how wide a clip with no set length draws, to keep clips on a track from covering each other. */
const labelWidth = (label: string, detail: string) => 24 + label.length * 6.4 + (detail ? 5 + Math.min(150, detail.length * 6.1) : 0);

/** The narrowest a clip draws, so a short one can still be picked up. */
const MIN_CLIP_WIDTH = 10;

/** What a track is called, and what its tooltip adds: a named actor's says who plays it, an unnamed one goes by the object's name. */
export function trackTitle(track: SequenceTrack, sequence: MachinimaSequence | null, names: ReadonlyArray<{ tag: string; name: string }>): { name: string; title: string } {
  const label = KotOR.trackLabel(sequence, track);
  if (track.kind !== 'actor') return { name: label, title: label };
  const object = objectTitle(track.tag, names);
  return track.name ? { name: label, title: `${label}, played by ${object.title}` } : object;
}

function objectTitle(tag: string, names: ReadonlyArray<{ tag: string; name: string }>): { name: string; title: string } {
  const [, base, nth] = /^(.*?)(#\d+)?$/.exec(tag)!;
  const known = names.find((n) => n.tag.toLowerCase() === base.toLowerCase())?.name;
  if (known) return { name: nth ? `${known} ${nth}` : known, title: `${known} (${tag})` };
  return { name: tag === 'pc' ? 'Your character' : tag, title: tag };
}

interface TimelineProps {
  sequence: MachinimaSequence | null;
  time: number;
  duration: number;
  selection: Selection;
  /** Nothing can be changed now (a preview runs). */
  locked: boolean;
  /** Names for the tags in this area, for the actors' tracks. */
  names: ReadonlyArray<{ tag: string; name: string }>;
  onSelect: (selection: Selection) => void;
  onScrub: (t: number) => void;
  /** Change the sequence. Edits with the same `drag` start over from how it was, and undo as one. */
  onEdit: (mutate: (sequence: MachinimaSequence) => void, drag: number) => void;
  /** The part that plays, or null for all of it. */
  range: { start: number; end: number } | null;
  /** Drags snap; Ctrl while dragging does the other. */
  snapping: boolean;
  onSnapping: (on: boolean) => void;
  /** Ask which kind of track to add, at a place on screen. */
  onAddTrack: (x: number, y: number) => void;
  onMenu: (target: MenuTarget, x: number, y: number) => void;
  /** Files were dropped at a time, on a track. */
  onFiles: (files: File[], t: number, track?: string) => void;
}

interface Drag {
  kind: 'scrub' | 'box' | 'items' | 'clipStart' | 'clipEnd' | 'shot' | 'shotStart' | 'shotEnd' | 'transition' | 'in' | 'out' | 'volume';
  /** The key, clip or shot held. */
  itemId: string;
  id: number;
  startX: number;
  startY: number;
  moved: boolean;
  min: number;
  max: number;
  /** Seconds from the time being dragged to where it was picked up. */
  grab: number;
  /** The scale when the drag began: it stays put while the sequence's length changes. */
  pps: number;
  /** Times to snap to: what does not move along. */
  points: number[];
  /** Alt is held: a shot's clips stay where they are. */
  cameraOnly: boolean;
  /** The shot's place when the drag began. */
  shot?: ShotRange;
  /** For a drag that changes the sequence once let go: the time it is at. */
  at?: number;
  /** For shots being moved: how many of the others they would go after. */
  to?: number;
  /** What a click here picks, and whether it adds to what is picked. */
  item?: { kind: ItemKind; add: boolean };
  /** What moves. */
  items?: SequenceItems;
  /** The time of the key or clip held, when the drag began, and how long the clip lasts. */
  origin?: number;
  length?: number;
  /** For clips: the track the held one is on, and the picked ones there, which change track with it. */
  from?: ClipTrack;
  along?: string[];
  /** For a box: the corner it began at, in the content, and what was picked before. */
  corner?: { x: number; y: number };
  before?: Selection;
  /** For a volume point: which one, or null for a new one at `origin`, and the top and height of its clip. */
  point?: number | null;
  top?: number;
}

/** The line at what is being dragged, with its time or length. */
interface Guide { t: number; text: string; snapped: boolean }

let nextDrag = 1;

export const Timeline: React.FC<TimelineProps> = ({ sequence, time, duration, selection, locked, names, range, snapping, onSnapping, onSelect, onScrub, onEdit, onAddTrack, onMenu, onFiles }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  /** The playhead layer: over the tracks, moved along with their scroll. */
  const overRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(600);
  /** Pixels a second, or null to fit the whole sequence. */
  const [zoom, setZoom] = useState<number | null>(null);
  const [hoverT, setHoverT] = useState<number | null>(null);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [, redraw] = useState(0);
  const drag = useRef<Drag | null>(null);
  /** A track held by its name, to move it up or down. */
  const trackDrag = useRef<{ trackId: string; id: number; startY: number; moved: boolean } | null>(null);
  /** After a zoom: the time to keep at this many pixels from the tracks' left side. */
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

  useSounds();

  // The sequence is edited in place, so all of this is worked out on every render (it is cheap).
  const tracks = sequence?.tracks ?? [];
  const shots = KotOR.shotRanges(sequence);
  const keys = KotOR.shownKeys(sequence);
  const camera = KotOR.cameraTrack(sequence);
  /** Every clip with its track and how long it lasts (undefined for one with no set length). */
  const clips = KotOR.clipTracks(sequence).flatMap((track) => (track.clips as Clip[])
    .map((clip) => ({ track, clip, seconds: KotOR.Machinima.clipSeconds(clip, track) })));
  const span = duration >= 1 ? duration : EMPTY_SPAN;
  const fitPps = (view - PAD - PAD_END) / span;
  const maxPps = Math.max(fitPps, Math.min(MAX_PPS, (MAX_WIDTH - PAD - PAD_END) / span));
  const pps = drag.current?.pps ?? Math.max(fitPps, Math.min(maxPps, zoom ?? fitPps));
  const zoomed = pps > fitPps * 1.001;
  const x = (t: number) => PAD + t * pps;
  // A clip can run past the end of the take; leave room to show all of it.
  const lastEnd = clips.reduce((end, { clip, seconds }) => Math.max(end, clip.t + (seconds ?? 0)), 0);
  const width = Math.max(view, Math.ceil(x(span) + PAD_END), Math.ceil(x(lastEnd) + PAD));
  /** The time under a pointer; it can be past the end, or before the start. */
  const rawT = (clientX: number) => {
    const el = scrollRef.current!;
    return (clientX - el.getBoundingClientRect().left - GUTTER + el.scrollLeft - PAD) / pps;
  };
  const tAt = (clientX: number) => Math.max(0, rawT(clientX));

  /** Nothing goes past the end of the take, once it has one. */
  const end = shots.length ? duration : Infinity;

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

  /** Zoom by a factor, keeping the time at `px` (from the tracks' left side) where it is. */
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

  // Bring a newly picked clip's track into sight (a clip just added may be on one below).
  const onlyClip = itemCount(selection) === 1 ? selection.clips[0] : undefined;
  useEffect(() => {
    const el = scrollRef.current;
    const clip = onlyClip && !drag.current ? el?.querySelector('.mtl-clip.is-selected') : null;
    if (!el || !clip) return;
    const box = el.getBoundingClientRect();
    const at = clip.getBoundingClientRect();
    if (at.bottom > box.top + el.clientHeight - 6) el.scrollTop += at.bottom - (box.top + el.clientHeight) + 6;
    else if (at.top < box.top + RULER + 6) el.scrollTop -= box.top + RULER + 6 - at.top;
  }, [onlyClip]);

  // --- dragging ---------------------------------------------------------------

  /** Times worth snapping to: the playhead, the cuts, the keys, and where clips start and end. */
  const snapPoints = (skip: SequenceItems = NOTHING): number[] => [
    0, time, ...shots.map((s) => s.end), ...(duration >= 1 ? [duration] : []), ...(range ? [range.start, range.end] : []),
    ...keys.filter(({ key }) => !skip.keys.includes(key.id)).map(({ t }) => t),
    ...clips.flatMap(({ clip, seconds }) => (skip.clips.includes(clip.id) ? [] : seconds ? [clip.t, clip.t + seconds] : [clip.t])),
  ];

  /** `t` moved to the nearest point, or to a hundredth of a second. */
  const snap = (d: Drag, t: number, off: boolean): { t: number; snapped: boolean } => {
    const near = off ? undefined : KotOR.snapPoint(t, d.points, SNAP / pps);
    return near === undefined ? { t: Math.round(t * 100) / 100, snapped: false } : { t: near, snapped: true };
  };

  const isPicked = (kind: ItemKind, id: string) => selection[kind].includes(id);

  /** Pick what the box touches, but nothing on a locked track. */
  const pickBox = (d: Drag, clientX: number, clientY: number) => {
    const content = contentRef.current!.getBoundingClientRect();
    const at = { x: Math.max(GUTTER, clientX - content.left), y: Math.max(RULER, clientY - content.top) };
    const left = Math.min(at.x, d.corner!.x), top = Math.min(at.y, d.corner!.y);
    const width = Math.abs(at.x - d.corner!.x), height = Math.abs(at.y - d.corner!.y);
    setBox({ left, top, width, height });
    const touched = (kind: 'key' | 'clip'): string[] => [...contentRef.current!.querySelectorAll<HTMLElement>(`[data-${kind}]`)].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.right - content.left >= left && r.left - content.left <= left + width
        && r.bottom - content.top >= top && r.top - content.top <= top + height;
    }).map((el) => el.dataset[kind]!);
    const merge = (a: string[], b: string[]) => [...new Set([...a, ...b])];
    onSelect({
      shots: [],
      keys: merge(d.before!.keys, camera?.locked ? [] : touched('key')),
      clips: merge(d.before!.clips, touched('clip').filter((id) => !KotOR.findClip(sequence, id)?.track.locked)),
    });
  };

  /** The track under the pointer that the clips held can go to. */
  const trackUnder = (d: Drag, clientY: number): ClipTrack | undefined => {
    const row = [...contentRef.current!.querySelectorAll<HTMLElement>('.mtl-row[data-track]')].find((el) => {
      const r = el.getBoundingClientRect();
      return clientY >= r.top && clientY < r.bottom;
    });
    const track = KotOR.findTrack(sequence, row?.dataset.track);
    return track && track.kind !== 'camera' && track.kind === d.from?.kind && !track.locked ? track : undefined;
  };

  // Scrub from the ruler; pick with a box from the tracks; move and trim keys, clips and shots.
  useEffect(() => {
    const moveHeldTrack = (e: PointerEvent) => {
      const held = trackDrag.current!;
      const el = scrollRef.current;
      if (!el || (!held.moved && Math.abs(e.clientY - held.startY) < 5)) return;
      held.moved = true;
      const box = el.getBoundingClientRect();
      if (e.clientY > box.top + el.clientHeight - 16) el.scrollTop += 8;
      else if (e.clientY < box.top + RULER + 16) el.scrollTop -= 8;
      // It goes after every other track whose middle is above the pointer.
      let to = 0;
      el.querySelectorAll<HTMLElement>('.mtl-row[data-track]').forEach((row) => {
        const at = row.getBoundingClientRect();
        if (row.dataset.track !== held.trackId && at.top + at.height / 2 < e.clientY) to++;
      });
      if (tracks.findIndex((track) => track.id === held.trackId) !== to) onEdit((s) => KotOR.moveTrack(s, held.trackId, to), held.id);
      else redraw((n) => n + 1);
    };
    const move = (e: PointerEvent) => {
      if (trackDrag.current) { moveHeldTrack(e); return; }
      const d = drag.current;
      const el = scrollRef.current;
      if (!d || !el) return;
      const upDown = d.kind === 'box' || d.kind === 'volume' || (d.kind === 'items' && !!d.from);
      if (d.kind !== 'scrub' && !d.moved && Math.abs(e.clientX - d.startX) < 3 && (!upDown || Math.abs(e.clientY - d.startY) < (d.kind === 'items' ? 8 : 3))) return;
      // Held with Ctrl or Shift, but it was not a click: it is moved on its own unless it was picked.
      if (!d.moved && d.item?.add && !isPicked(d.item.kind, d.itemId)) onSelect(pick(d.item.kind, d.itemId));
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

      if (d.kind === 'volume') {
        const { clip: held } = KotOR.findClip(sequence, d.itemId)!;
        const { t, snapped } = snap(d, within(raw), loose);
        const level = levelAt(e.clientY - d.top!, d.length!);
        onEdit((s) => {
          const { clip } = KotOR.findClip(s, d.itemId)!;
          if (clip.type !== 'sound') return;
          const index = d.point ?? KotOR.addVolumePoint(clip, KotOR.fileTime(clip, d.origin!));
          KotOR.moveVolumePoint(clip, index, KotOR.fileTime(clip, t), level);
        }, d.id);
        setGuide({ t: Math.max(held.t, t), snapped, text: `${Math.round(level * 100)}% at ${t.toFixed(2)} s` });
        return;
      }

      if (d.kind === 'shot') {
        d.at = raw;
        // They go after every other shot whose middle is before the pointer.
        d.to = shots.filter((s) => !d.items!.shots.includes(s.id) && (s.start + s.end) / 2 < rawT(e.clientX)).length;
        redraw((n) => n + 1);
        return;
      }

      let { t, snapped } = snap(d, within(raw), loose);
      if (d.kind === 'items' && !loose && d.length) {
        // Its end snaps too, when that is nearer.
        const length = d.length;
        const end = snap(d, within(raw) + length, false);
        if (end.snapped && (!snapped || Math.abs(end.t - length - raw) < Math.abs(t - raw))) { t = end.t - length; snapped = true; }
      }
      const kept = within(t);
      snapped = snapped && kept === t;
      t = Math.round(kept * 1000) / 1000;

      if (d.kind === 'items') {
        const target = d.from ? trackUnder(d, e.clientY) : undefined;
        onEdit((s) => {
          KotOR.moveItems(s, d.items!, t - d.origin!);
          if (target && target.id !== d.from!.id) KotOR.moveToTrack(s, d.along!, target.id);
        }, d.id);
        onScrub(d.item!.kind === 'keys' ? KotOR.keyViewTime(KotOR.Machinima.sequence!, d.itemId) : t);
        setGuide({ t, snapped, text: `${t.toFixed(2)} s` });
      } else if (d.kind === 'in' || d.kind === 'out') {
        const point = d.kind;
        onEdit((s) => KotOR.setRangePoint(s, point, t), d.id);
        // The last picture it plays.
        onScrub(point === 'out' && t < duration ? t - BEFORE_CUT : t);
        setGuide({ t, snapped, text: `${point === 'in' ? 'In' : 'Out'} ${t.toFixed(2)} s` });
      } else if (d.kind === 'clipStart') {
        onEdit((s) => KotOR.trimClipStart(KotOR.findClip(s, d.itemId)!.clip, t), d.id);
        onScrub(t);
        setGuide({ t, snapped, text: `${(d.origin! + d.length! - t).toFixed(2)} s long` });
      } else if (d.kind === 'clipEnd') {
        const seconds = t - d.origin!;
        onEdit((s) => {
          const { clip, track } = KotOR.findClip(s, d.itemId)!;
          KotOR.setClipLength(clip, seconds, clip.type === 'anim' ? KotOR.Machinima.clipSeconds({ ...clip, length: undefined }, track) : undefined);
        }, d.id);
        setGuide({ t, snapped, text: `${seconds.toFixed(2)} s long` });
      } else if (d.kind === 'transition') {
        const seconds = t - d.shot!.start;
        onEdit((s) => KotOR.setTransitionLength(KotOR.shotRanges(s).find((r) => r.id === d.itemId)!.shot, seconds), d.id);
        setGuide({ t, snapped, text: `${seconds.toFixed(2)} s long` });
      } else if (d.kind === 'shotEnd') {
        const seconds = t - d.shot!.start;
        const alone = d.cameraOnly;
        onEdit((s) => KotOR.setShotLength(s, d.itemId, seconds, !alone), d.id);
        // Its last picture.
        onScrub(d.shot!.index < shots.length - 1 ? t - BEFORE_CUT : t);
        setGuide({ t, snapped, text: `${seconds.toFixed(2)} s long` });
      } else {
        // The rest moves up once it is let go; until then the edge follows the pointer.
        d.at = t;
        onScrub(Math.max(d.shot!.start, t));
        setGuide({ t, snapped, text: `${(d.shot!.end - t).toFixed(2)} s long` });
      }
    };
    const up = (e: PointerEvent) => {
      if (trackDrag.current) { trackDrag.current = null; redraw((n) => n + 1); return; }
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      setGuide(null);
      setBox(null);
      const dropped = d.moved && e.type !== 'pointercancel';
      if (!d.moved && d.item) {
        // A click: pick it, or pick it as well, or drop it.
        if (d.item.add) onSelect(toggle(selection, d.item.kind, d.itemId));
        else {
          onSelect(pick(d.item.kind, d.itemId));
          onScrub(d.item.kind === 'shots' ? Math.min(span, tAt(e.clientX)) : d.item.kind === 'keys' ? KotOR.keyViewTime(sequence!, d.itemId) : d.origin!);
        }
      } else if (d.kind === 'box') {
        if (!d.moved && !adding(e)) { onSelect(NOTHING); onScrub(Math.min(span, tAt(e.clientX))); }
      } else if (d.kind === 'shot') {
        if (dropped && d.to !== undefined && !staysPut(d)) {
          const { items, to, cameraOnly } = d;
          onEdit((s) => KotOR.moveShots(s, items!.shots, to, !cameraOnly), d.id);
          onScrub(KotOR.shotRanges(KotOR.Machinima.sequence).find((s) => s.id === d.itemId)!.start);
        }
      } else if (d.kind === 'shotStart') {
        const { at, shot, cameraOnly } = d;
        if (dropped && at !== undefined && at !== shot!.start) {
          onEdit((s) => KotOR.trimShotStart(s, d.itemId, at - shot!.start, !cameraOnly), d.id);
          onScrub(shot!.start);
        }
      }
      // Fit the sequence's new length, now that the scale may change.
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

  const hold = (e: React.PointerEvent, d: Pick<Drag, 'kind' | 'min' | 'max' | 'grab'> & Partial<Drag>) => {
    drag.current = { id: nextDrag++, itemId: '', startX: e.clientX, startY: e.clientY, moved: false, pps, points: [], cameraOnly: false, ...d };
  };

  /** Would the shots held go back to where they are? */
  const staysPut = (d: Drag) => KotOR.shotOrder(shots.length, shots.filter((s) => d.items!.shots.includes(s.id)).map((s) => s.index), d.to!).every((was, i) => was === i);

  /** Press on a key, clip or shot. One of several picked keeps the rest until it is let go. */
  const press = (e: React.PointerEvent, kind: ItemKind, id: string): { item: Drag['item']; items: SequenceItems } => {
    e.stopPropagation();
    e.preventDefault();
    const add = adding(e);
    const picked = isPicked(kind, id);
    if (!add && !picked) onSelect(pick(kind, id));
    return { item: { kind, add }, items: picked ? selection : pick(kind, id) };
  };
  /** A press on something that cannot be dragged now only picks it. */
  const pickOnly = (e: React.PointerEvent, kind: ItemKind, id: string) => onSelect(adding(e) ? toggle(selection, kind, id) : pick(kind, id));

  /** Hold keys and clips, by the one at `origin`. */
  const holdItems = (e: React.PointerEvent, itemId: string, item: Drag['item'], picked: SequenceItems, origin: number, more: Partial<Drag> = {}) => {
    const items = camera?.locked ? { ...picked, keys: [] } : picked;
    const { min, max } = KotOR.moveLimits(sequence!, items);
    hold(e, { kind: 'items', itemId, item, items, origin, points: snapPoints(items), grab: rawT(e.clientX) - origin, min: origin + min, max: origin + max, ...more });
  };

  /** Hold one of the points that set the part to play. */
  const startRange = (e: React.PointerEvent, point: 'in' | 'out') => {
    if (e.button !== 0 || locked || !range) return;
    e.stopPropagation();
    e.preventDefault();
    const at = point === 'in' ? range.start : range.end;
    hold(e, {
      kind: point, points: snapPoints().filter((t) => t !== at), grab: rawT(e.clientX) - at,
      min: point === 'in' ? 0 : range.start + KotOR.MIN_RANGE_SECONDS, max: point === 'in' ? range.end - KotOR.MIN_RANGE_SECONDS : duration,
    });
  };

  /** Press on an empty part of a track: a box when dragged, else the playhead goes there. */
  const startBox = (e: React.PointerEvent) => {
    e.stopPropagation();
    if (locked || !sequence || e.button !== 0) return;
    e.preventDefault();
    const content = contentRef.current!.getBoundingClientRect();
    hold(e, {
      kind: 'box', min: 0, max: span, grab: 0, corner: { x: e.clientX - content.left, y: e.clientY - content.top },
      before: adding(e) ? { ...NOTHING, keys: selection.keys, clips: selection.clips } : NOTHING,
    });
  };

  /** Hold a shot, to move it among the others. The only one just moves the playhead. */
  const startShot = (e: React.PointerEvent, shot: ShotRange) => {
    if (e.button !== 0) return;
    if (shots.length < 2 && !locked) { startScrub(e, shot.id); return; }
    const { item, items } = press(e, 'shots', shot.id);
    if (locked || camera?.locked) { pickOnly(e, 'shots', shot.id); return; }
    hold(e, { kind: 'shot', itemId: shot.id, item, items, shot, min: 0, max: Infinity, grab: rawT(e.clientX) - shot.start });
  };

  /** Hold one end of a shot, to change its length. */
  const startTrim = (e: React.PointerEvent, shot: ShotRange, kind: 'shotStart' | 'shotEnd') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect(pick('shots', shot.id));
    const at = kind === 'shotStart' ? shot.start : shot.end;
    // What comes after the end moves along with it, so there is no snapping to that.
    const points = snapPoints().filter((t) => kind === 'shotStart' || t < shot.end - 1e-6 || t === time);
    hold(e, {
      kind, itemId: shot.id, shot, points, grab: rawT(e.clientX) - at,
      min: kind === 'shotStart' ? -Infinity : shot.start + KotOR.MIN_SHOT_SECONDS,
      max: kind === 'shotStart' ? shot.end - KotOR.MIN_SHOT_SECONDS : Infinity,
    });
  };

  /** Hold the far edge of a transition, to change its length. */
  const startTransition = (e: React.PointerEvent, shot: ShotRange, seconds: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect(pickTransition(shot.id));
    const at = shot.start + seconds;
    hold(e, { kind: 'transition', itemId: shot.id, shot, points: snapPoints(), grab: rawT(e.clientX) - at, min: shot.start + KotOR.MIN_TRANSITION_SECONDS, max: shot.end });
  };

  /** A right click on a shot is on the cut at its end or start, when it is that near one. */
  const shotMenu = (e: React.MouseEvent, range: ShotRange) => {
    const from = (t: number) => Math.abs(rawT(e.clientX) - t) * pps;
    const cut = camera?.locked ? undefined : range.index > 0 && from(range.start) <= CUT_REACH ? range : from(range.end) <= CUT_REACH ? shots[range.index + 1] : undefined;
    menuAt(e, cut ? { kind: 'cut', id: cut.id } : { kind: 'shot', id: range.id, t: menuT(e) });
  };

  /** Hold one end of a clip, to change its length. */
  const startClipTrim = (e: React.PointerEvent, { clip, track, seconds = 0 }: typeof clips[number], kind: 'clipStart' | 'clipEnd') => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect(pick('clips', clip.id));
    const points = snapPoints(pick('clips', clip.id));
    // An animation's own length is where most of them should end.
    const natural = clip.type === 'anim' ? KotOR.Machinima.clipSeconds({ ...clip, length: undefined }, track) : undefined;
    if (natural) points.push(clip.t + natural);
    // A sound can last as long as its file.
    const file = clip.type === 'sound' && !clip.loop ? KotOR.soundShape(clip.sound) : null;
    const fileEnd = clip.type === 'sound' && file ? Math.max(clip.t + KotOR.MIN_CLIP_SECONDS, clip.t + file.duration - (clip.from ?? 0)) : Infinity;
    const at = kind === 'clipStart' ? clip.t : clip.t + seconds;
    hold(e, {
      kind, itemId: clip.id, points, origin: clip.t, length: seconds, grab: rawT(e.clientX) - at,
      min: kind === 'clipStart' ? KotOR.earliestStart(clip) : clip.t + KotOR.MIN_CLIP_SECONDS, max: kind === 'clipStart' ? clip.t + seconds - KotOR.MIN_CLIP_SECONDS : fileEnd,
    });
  };

  /** Hold a point of a sound's volume line, or the line itself to put a point there. */
  const startVolume = (e: React.PointerEvent, clip: KotOR.SoundClip, index: number | null) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const box = (e.currentTarget as Element).closest('.mtl-clip')!.getBoundingClientRect();
    const at = index === null ? rawT(e.clientX) : clip.t + clip.points![index].at - (clip.from ?? 0);
    hold(e, {
      kind: 'volume', itemId: clip.id, point: index, origin: at, points: snapPoints(pick('clips', clip.id)), top: box.top + 1, length: box.height - 2,
      grab: rawT(e.clientX) - at, min: clip.t, max: clip.t + clip.length,
    });
  };

  /** Move the playhead from here, picking the shot pressed on (or nothing). */
  const startScrub = (e: React.PointerEvent, shot?: string) => {
    e.stopPropagation();
    if (locked || !sequence || e.button !== 0) return;
    e.preventDefault();
    hold(e, { kind: 'scrub', min: 0, max: span, grab: 0 });
    onSelect(shot === undefined ? NOTHING : pick('shots', shot));
    onScrub(Math.min(span, tAt(e.clientX)));
  };

  const startKey = (e: React.PointerEvent, id: string, t: number) => {
    if (e.button !== 0) return;
    const { item, items } = press(e, 'keys', id);
    if (locked || camera?.locked) { pickOnly(e, 'keys', id); if (!locked && !adding(e)) onScrub(KotOR.keyViewTime(sequence!, id)); return; }
    holdItems(e, id, item, items, t);
  };

  const startClip = (e: React.PointerEvent, { clip, track, seconds }: typeof clips[number]) => {
    if (e.button !== 0) return;
    const { item, items } = press(e, 'clips', clip.id);
    // A locked track's clip is only picked, and the playhead goes to it.
    if (locked || track.locked) { pickOnly(e, 'clips', clip.id); if (!locked && !adding(e)) onScrub(clip.t); return; }
    const along = items.clips.filter((id) => KotOR.findClip(sequence, id)?.track === track);
    holdItems(e, clip.id, item, items, clip.t, { length: seconds, from: track, along });
  };

  /** Enter or Space on a focused key, clip or shot (a click with no pointer). */
  const pickByKey = (e: React.MouseEvent, kind: ItemKind, id: string, t: number) => {
    if (e.detail !== 0) return;
    if (adding(e)) { onSelect(toggle(selection, kind, id)); return; }
    onSelect(pick(kind, id));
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

  const onHover = (e: React.PointerEvent) => { if (sequence) setHoverT(tAt(e.clientX)); };

  // --- tracks -----------------------------------------------------------------

  const startTrack = (e: React.PointerEvent, trackId: string) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).focus();
    onSelect(pickTrack(trackId));
    if (!locked) trackDrag.current = { trackId, id: nextDrag++, startY: e.clientY, moved: false };
  };

  const trackKeys = (e: React.KeyboardEvent, trackId: string, at: number) => {
    const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!step || !e.altKey || locked) return;
    e.preventDefault();
    const to = at + step;
    if (to >= 0 && to < tracks.length) onEdit((s) => KotOR.moveTrack(s, trackId, to), nextDrag++);
  };

  const setTrack = (track: SequenceTrack, patch: Parameters<typeof KotOR.setTrack>[1]) => onEdit((s) => KotOR.setTrack(KotOR.findTrack(s, track.id)!, patch), nextDrag++);

  const held = drag.current?.moved ? drag.current : null;
  /** Where held shots would go: the cut they would be put at. */
  const dropAt = held?.kind === 'shot' && held.to !== undefined && !staysPut(held)
    ? (shots.filter((s) => !held.items!.shots.includes(s.id))[held.to - 1]?.end ?? 0) : null;

  /** How long the transition into a shot lasts, 0 for a cut. The first shot has none. */
  const transitionOf = (range: ShotRange): number => KotOR.transitionInto(range)?.length ?? 0;

  /** The shots, end to end, with their keys. */
  const cameraLane = () => (
    <>
      {!shots.length && <div className="mtl-empty" style={{ width: view }}>No shots yet. Frame one with the fly camera (F8), then press Shot.</div>}
      {shots.map((range) => {
        const moving = held?.kind === 'shot' && held.items!.shots.includes(range.id);
        const trimming = held?.kind === 'shotStart' && held.itemId === range.id;
        const start = held?.at === undefined ? range.start : moving ? range.start + held.at - held.shot!.start : trimming ? held.at : range.start;
        const seconds = (trimming ? range.end - start : range.end - range.start);
        const w = Math.max(6, seconds * pps);
        const active = KotOR.shotAt(shots, time) === range;
        const picked = isPicked('shots', range.id);
        const byGame = KotOR.isGameShot(range.shot);
        const title = `${shotTitle(range)} \u00b7 ${seconds.toFixed(2)} s${byGame ? ' \u00b7 filmed by the game\u2019s camera' : ''}`;
        const canTrim = !locked && !camera?.locked;
        const lead = Math.min(w, transitionOf(range) * pps);
        return (
          <button type="button" key={range.id} className={`mtl-shot${active ? ' is-active' : ''}${picked ? ' is-selected' : ''}${moving ? ' is-moving' : ''}${trimming ? ' is-trimming' : ''}${byGame ? ' is-game' : ''}`} style={{ left: x(start), width: w }}
            title={title} aria-label={title} aria-pressed={picked}
            onPointerDown={(e) => startShot(e, range)}
            onContextMenu={(e) => shotMenu(e, range)}
            onClick={(e) => pickByKey(e, 'shots', range.id, range.start)}>
            {w - lead > 44 && <span className="mtl-shot-label" style={lead ? { left: lead + 8 } : undefined}>{shotTitle(range)}<em>{seconds.toFixed(1)}s</em></span>}
            {byGame && w - lead > 100 && <span className="mtl-shot-game" style={lead ? { left: lead + 8 } : undefined}>Game camera</span>}
            {canTrim && w >= 20 && <span className="mtl-edge is-start" title="Drag to trim the start (Alt: leave the clips)" onPointerDown={(e) => startTrim(e, range, 'shotStart')} />}
            {canTrim && <span className="mtl-edge is-end" title="Drag to change the length (Alt: leave the clips)" onPointerDown={(e) => startTrim(e, range, 'shotEnd')} />}
          </button>
        );
      })}
      {shots.map((range) => {
        const seconds = transitionOf(range);
        // Not over a shot that is being moved or trimmed from its start.
        if (!seconds || held?.kind === 'shot' || held?.kind === 'shotStart') return null;
        const picked = selection.transition === range.id;
        const w = Math.max(8, seconds * pps);
        const name = KotOR.transitionName(range.shot.transition!);
        const problem = KotOR.transitionProblem(shots, range);
        const title = `${name} into ${shotTitle(range)} \u00b7 ${seconds.toFixed(2)} s${problem ? ` \u00b7 ${problem}` : ''}`;
        return (
          <button type="button" key={`into${range.id}`} className={`mtl-transition${picked ? ' is-selected' : ''}${problem ? ' is-idle' : ''}`} style={{ left: x(range.start), width: w }}
            title={title} aria-label={title} aria-pressed={picked}
            onPointerDown={(e) => { if (e.button !== 0) return; e.stopPropagation(); onSelect(pickTransition(range.id)); }}
            onContextMenu={(e) => menuAt(e, { kind: 'cut', id: range.id })}
            onClick={(e) => { if (e.detail === 0) onSelect(pickTransition(range.id)); }}>
            <svg viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true"><path d="M0 10 10 0V10Z" /></svg>
            {w > name.length * 5.6 + 14 && <span className="mtl-transition-label">{name}</span>}
            {!locked && !camera?.locked && <span className="mtl-edge is-end" title="Drag to set how long it lasts" onPointerDown={(e) => startTransition(e, range, seconds)} />}
          </button>
        );
      })}
      {keys.map(({ key, range, t }, n) => {
        // A held shot's keys are not drawn: they go along with it.
        if (held?.kind === 'shot' ? held.items!.shots.includes(range.id) : held?.kind === 'shotStart' && range.id === held.itemId && t < held.at!) return null;
        const selected = isPicked('keys', key.id);
        // Two keys on a cut are drawn one above the other.
        const isCutIn = n > 0 && Math.abs(t - keys[n - 1].t) <= 1e-6;
        const title = `Key ${n + 1} \u00b7 ${t.toFixed(2)}s \u00b7 ${key.ease ?? 'linear'} \u00b7 ${Math.round(key.fov ?? 55)}\u00b0`;
        return (
          <button type="button" key={key.id} data-key={key.id} aria-pressed={selected}
            className={`mtl-key ease-${key.ease ?? 'linear'}${selected ? ' is-selected' : ''}${isCutIn ? ' is-cut-in' : ''}`}
            style={{ left: x(t) }} title={title} aria-label={title}
            onPointerDown={(e) => startKey(e, key.id, t)}
            onContextMenu={(e) => menuAt(e, { kind: 'key', id: key.id })}
            onClick={(e) => pickByKey(e, 'keys', key.id, t)} />
        );
      })}
      {shots.slice(1).map((range) => <span key={`cut${range.id}`} className="mtl-cut" style={{ left: x(range.start) }} title="Cut" />)}
      {dropAt !== null && <span className="mtl-drop" style={{ left: x(dropAt) }} />}
    </>
  );

  /** A track's clips, on as many rows as it takes for none to cover another. */
  const clipLane = (track: ClipTrack) => {
    const row = track.kind === 'sound' ? SOUND_ROW : CLIP_ROW;
    const items = clips.filter((c) => c.track === track).map((place) => {
      const { clip, seconds } = place;
      const label = CLIP_LABEL[clip.type];
      const detail = KotOR.clipSummary(clip);
      const bar = (seconds ?? 0) * pps;
      // One with a length is drawn as long as it lasts; a flourish also shows what it is, however short.
      const timed = seconds !== undefined && clip.type !== 'flourish';
      return { place, label, detail, bar, timed, start: x(clip.t), width: timed ? Math.max(MIN_CLIP_WIDTH, bar) : Math.max(labelWidth(label, detail), bar) };
    });
    const rows = KotOR.stackRows(items, -1); // end to end stays on one row
    const lane = items.map(({ place, label, detail, bar, timed, start, width: w }, n) => {
      const { clip, seconds } = place;
      const selected = isPicked('clips', clip.id);
      const problems = KotOR.clipProblems(clip, sequence);
      if (clip.type === 'sound' && clip.sound && KotOR.soundShape(clip.sound) === null) problems.push(KotOR.isOwnSound(clip.sound) ? `this browser has no ${clip.sound}` : 'this game has no such sound');
      const span = KotOR.isSpan(clip) ? clip : null;
      const canTrim = seconds !== undefined && !locked && !track.locked && (!timed || w >= MIN_EDGE_WIDTH);
      const fades = span ? { in: Math.min(w, (span.fadeIn ?? 0) * pps), out: Math.min(w, (span.fadeOut ?? 0) * pps) } : null;
      return (
        <button type="button" key={clip.id} data-clip={clip.id} aria-pressed={selected}
          className={`mtl-clip clip-${clip.type}${selected ? ' is-selected' : ''}${problems.length ? ' is-invalid' : ''}${timed ? ' is-timed' : ''}`}
          style={{ left: start, top: 5 + rows[n] * row, height: row - 4, width: timed ? w : undefined, minWidth: timed ? undefined : bar }}
          title={`${KotOR.CLIP_INFO[clip.type].label} at ${clip.t.toFixed(2)} s${detail ? ` \u00b7 ${detail}` : ''}${seconds === undefined ? '' : ` \u00b7 lasts ${seconds.toFixed(2)} s`}${problems.length ? ` \u00b7 needs fixing: ${problems.join('; ')}` : ''}`}
          onPointerDown={(e) => startClip(e, place)}
          onContextMenu={(e) => menuAt(e, { kind: 'clip', id: clip.id, t: menuT(e) })}
          onClick={(e) => pickByKey(e, 'clips', clip.id, clip.t)}>
          {clip.type === 'sound' && <Waveform clip={clip} width={w} />}
          {fades && fades.in > 3 && <span className="mtl-fade is-in" style={{ width: fades.in }} />}
          {fades && fades.out > 3 && <span className="mtl-fade is-out" style={{ width: fades.out }} />}
          {!timed && bar > 0 && <span className="mtl-clip-bar" style={{ width: bar }} />}
          <span className="mtl-clip-name">{label}</span>
          {detail && <span className="mtl-clip-detail">{detail}</span>}
          {clip.type === 'sound' && clip.sound && (clip.points || selected) && (
            <VolumeLine clip={clip} width={w - 3} height={row - 6} canEdit={selected && !locked && !track.locked}
              onHold={(e, index) => startVolume(e, clip, index)}
              onDelete={(index) => onEdit((s) => { const place = KotOR.findClip(s, clip.id); if (place?.clip.type === 'sound') KotOR.removeVolumePoint(place.clip, index); }, nextDrag++)} />
          )}
          {canTrim && span && <span className="mtl-edge is-start" title="Drag to change where it starts" onPointerDown={(e) => startClipTrim(e, place, 'clipStart')} />}
          {canTrim && <span className="mtl-edge" style={{ left: Math.max(0, (timed ? w : bar) - 8) }} title="Drag to change where it ends" onPointerDown={(e) => startClipTrim(e, place, 'clipEnd')} />}
        </button>
      );
    });
    return { lane, height: Math.max(1, ...rows.map((r) => r + 1)) * row + 8 };
  };

  const noClips = !clips.length;

  return (
    <div className={`mtl${locked ? ' is-locked' : ''}`}>
      <div className="mtl-scroll" ref={scrollRef}
        onDragOver={(e) => { if (sequence && !locked && e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setHoverT(tAt(e.clientX)); } }}
        onDrop={(e) => {
          const files = [...e.dataTransfer.files];
          e.preventDefault();
          if (files.length && sequence && !locked) onFiles(files, Math.min(end, Math.round(tAt(e.clientX) * 100) / 100), (e.target as Element).closest<HTMLElement>('[data-track]')?.dataset.track);
        }}
        onScroll={(e) => { if (overRef.current) overRef.current.style.transform = `translateX(${-e.currentTarget.scrollLeft}px)`; }}>
        <div className="mtl-content" ref={contentRef} style={{ width: GUTTER + width }} onPointerLeave={() => setHoverT(null)}>
          <div className="mtl-row is-ruler">
            <div className="mtl-corner">
              <IconButton className="mtl-snap" active={snapping} title={snapping ? 'Snapping is on: drags stop at the playhead, cuts, keys and clips (hold Ctrl to move freely)' : 'Snapping is off (hold Ctrl while dragging to snap)'}
                onClick={() => onSnapping(!snapping)}><IconMagnet size={13} /></IconButton>
              <IconButton title="Zoom out (Ctrl + wheel)" onClick={() => zoomBy(1 / ZOOM_STEP)} disabled={!zoomed}><IconMinus size={12} /></IconButton>
              <button type="button" className="mbtn mbtn-ghost mbtn-sm" title="Show the whole sequence" onClick={() => setZoom(null)} disabled={!zoomed}>Fit</button>
              <IconButton title="Zoom in (Ctrl + wheel)" onClick={() => zoomBy(ZOOM_STEP)} disabled={!sequence || pps >= maxPps * 0.999}><IconPlus size={12} /></IconButton>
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

          {tracks.map((track, at) => {
            const { name, title } = trackTitle(track, sequence, names);
            const isCamera = track.kind === 'camera';
            const picked = selection.track === track.id;
            const lifted = trackDrag.current?.moved && trackDrag.current.trackId === track.id;
            const { lane, height } = track.kind === 'camera' ? { lane: cameraLane(), height: undefined } : clipLane(track);
            return (
              <div key={track.id} data-track={track.id} className={`mtl-row${track.muted ? ' is-muted' : ''}${track.locked ? ' is-track-locked' : ''}${picked ? ' is-picked' : ''}${lifted ? ' is-held' : ''}`}>
                <div className="mtl-label" onContextMenu={(e) => menuAt(e, { kind: 'trackName', id: track.id })}>
                  <button type="button" className="mtl-track-name" title={`${title}. Drag to reorder (or Alt and the up and down arrows)`} aria-pressed={picked}
                    onPointerDown={(e) => startTrack(e, track.id)} onKeyDown={(e) => trackKeys(e, track.id, at)}
                    onClick={(e) => { if (e.detail === 0) onSelect(pickTrack(track.id)); }}>
                    <span className={`mtl-swatch is-${track.kind}`} /><span className="mtl-name">{name}</span>
                    <em>{track.kind === 'camera' ? track.shots.length : track.clips.length}</em>
                  </button>
                  {track.follow === false && (
                    <IconButton className="mtl-toggle" active disabled={locked} title={`${name} keeps its times when shots change. Click to make it follow the shots`}
                      onClick={() => setTrack(track, { follow: true })}><IconPin size={12} /></IconButton>
                  )}
                  {!isCamera && (
                    <IconButton className="mtl-toggle" active={!!track.muted} disabled={locked} title={track.muted ? `Unmute ${name}` : `Mute ${name}: takes and previews skip its clips`}
                      onClick={() => setTrack(track, { muted: !track.muted })}>{track.kind === 'sound' ? (track.muted ? <IconSpeakerOff size={12} /> : <IconSpeaker size={12} />) : track.muted ? <IconEyeOff size={12} /> : <IconEye size={12} />}</IconButton>
                  )}
                  <IconButton className="mtl-toggle" active={!!track.locked} disabled={locked} title={track.locked ? `Unlock ${name}` : `Lock ${name}: what is on it stays as it is`}
                    onClick={() => setTrack(track, { locked: !track.locked })}>{track.locked ? <IconLock size={12} /> : <IconUnlock size={12} />}</IconButton>
                </div>
                <div className={`mtl-lane${isCamera ? ' is-camera' : ''}`} style={{ height }} onPointerDown={startBox} onPointerMove={onHover} onContextMenu={(e) => menuAt(e, { kind: 'track', id: track.id, t: menuT(e) })}>
                  {lane}
                </div>
              </div>
            );
          })}

          <div className="mtl-row is-rest">
            <div className="mtl-label">
              {sequence && (
                <button type="button" className="mbtn mbtn-ghost mbtn-sm" aria-haspopup="menu" disabled={locked} title="Add a track for overlays, effects, sound or an actor"
                  onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); onAddTrack(r.left, r.bottom + 4); }}><IconPlus size={11} /> Add track</button>
              )}
            </div>
            <div className="mtl-lane" onPointerDown={startBox} onPointerMove={onHover} onContextMenu={(e) => menuAt(e, { kind: 'rest', t: menuT(e) })}>
              {sequence && noClips && <div className="mtl-empty" style={{ width: view }}>Right-click a track, or press Add, to put a clip on it.</div>}
              {!sequence && <div className="mtl-empty" style={{ width: view }}>No sequence open</div>}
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
          {sequence && (
            <span className="mtl-playhead" style={{ transform: `translateX(${x(Math.min(time, span))}px)` }}>
              <span className="mtl-playhead-head" />
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
