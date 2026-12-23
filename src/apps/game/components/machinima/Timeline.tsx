import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as KotOR from "@apps/game/KotOR";
import type { CueLane, MachinimaCue, MachinimaTrack, ShotRange } from "@apps/game/KotOR";
import { IconButton } from "./controls";
import { IconEye, IconEyeOff, IconLock, IconMinus, IconPlus, IconUnlock } from "./icons";

/**
 * The machinima timeline: a ruler, the camera lane (one clip per shot, end to
 * end, with its keys as diamonds), then a lane for each actor with cues
 * and for the camera's aim and focus, the picture and the scene, under one playhead.
 * Drag on the ruler or an empty lane to scrub; drag a key or cue to retime
 * it. Ctrl and the wheel zooms, and it scrolls both ways. Lanes can be
 * muted, locked, and dragged by their names into another order. A right
 * click asks for the menu of whatever is under it.
 */

export type Selection = { kind: 'key' | 'cue' | 'shot'; index: number } | { kind: 'lane'; id: string; index: -1 } | null;

/** What a right click was on, and the time under it. */
export type MenuTarget =
  | { kind: 'key'; index: number }
  | { kind: 'cue'; index: number }
  | { kind: 'shot'; index: number; t: number }
  | { kind: 'laneName'; lane: CueLane }
  | { kind: 'lane'; lane: CueLane; t: number }
  | { kind: 'camera'; t: number }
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
  onRetime: (index: number, t: number) => void;
  /** Give a cue a new time; edits with the same `drag` undo as one. Returns its index afterwards. */
  onRetimeCue: (index: number, t: number, drag: number) => number;
  onSetLane: (id: string, patch: { muted?: boolean; locked?: boolean }) => void;
  /** Put a lane at `index` among the cue lanes; moves with the same `drag` undo as one. */
  onMoveLane: (id: string, index: number, drag: number) => void;
  onAddActor: () => void;
  onMenu: (target: MenuTarget, x: number, y: number) => void;
}

interface Drag {
  kind: 'scrub' | 'key' | 'cue';
  index: number;
  id: number;
  startX: number;
  moved: boolean;
  min: number;
  max: number;
  /** Seconds from the cue's time to where it was picked up. */
  grab: number;
  /** The scale when the drag began: it stays put while the track's length changes. */
  pps: number;
}

let nextDrag = 1;

export const Timeline: React.FC<TimelineProps> = ({ track, time, duration, selection, locked, names, onSelect, onScrub, onRetime, onRetimeCue, onSetLane, onMoveLane, onAddActor, onMenu }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  /** The playhead layer: over the lanes, moved along with their scroll. */
  const overRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState(600);
  /** Pixels a second, or null to fit the whole track. */
  const [zoom, setZoom] = useState<number | null>(null);
  const [hoverT, setHoverT] = useState<number | null>(null);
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
  /** Seconds each animation cue plays for, by cue index. */
  const lengths = cues.map((cue) => (cue.type === 'anim' ? KotOR.Machinima.animCueSeconds(cue) : undefined));
  // An animation can run past the end of the take; leave room to show all of it.
  const lastEnd = cues.reduce((end, cue, i) => Math.max(end, cue.t + (lengths[i] ?? 0)), 0);
  const width = Math.max(view, Math.ceil(x(span) + PAD_END), Math.ceil(x(lastEnd) + PAD));
  /** The time under a pointer; it can be past the end. */
  const tAt = (clientX: number) => {
    const el = scrollRef.current!;
    return Math.max(0, (clientX - el.getBoundingClientRect().left - GUTTER + el.scrollLeft - PAD) / pps);
  };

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

  // Scrub from the ruler and lanes, retime from a key or cue.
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
      if (d.kind !== 'scrub' && !d.moved && Math.abs(e.clientX - d.startX) < 3) return;
      d.moved = true;
      const box = el.getBoundingClientRect();
      const right = box.left + el.clientWidth;
      if (e.clientX > right - EDGE) el.scrollLeft += 12;
      else if (e.clientX < box.left + GUTTER + EDGE) el.scrollLeft -= 12;
      if (d.kind === 'scrub') { onScrub(Math.min(span, tAt(e.clientX))); return; }
      const t = Math.round(Math.max(d.min, Math.min(d.max, tAt(e.clientX) - d.grab)) * 100) / 100;
      if (d.kind === 'key') {
        onRetime(d.index, t);
        onScrub(KotOR.keyViewTime(track!, d.index));
        return;
      }
      d.index = onRetimeCue(d.index, t, d.id);
      onScrub(t);
    };
    const up = () => {
      if (laneDrag.current) { laneDrag.current = null; redraw((n) => n + 1); return; }
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      if (d.kind === 'key' && keys[d.index]) onScrub(KotOR.keyViewTime(track!, d.index));
      else if (d.kind === 'cue' && cues[d.index] && !d.moved) onScrub(cues[d.index].t);
      // Fit the track's new length, now that the scale may change.
      redraw((n) => n + 1);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  });

  /** Move the playhead from here, picking the shot pressed on (or nothing). */
  const startScrub = (e: React.PointerEvent, shot?: number) => {
    e.stopPropagation();
    if (locked || !track || e.button !== 0) return;
    e.preventDefault();
    drag.current = { kind: 'scrub', index: -1, id: nextDrag++, startX: e.clientX, moved: false, min: 0, max: span, grab: 0, pps };
    onSelect(shot === undefined ? null : { kind: 'shot', index: shot });
    onScrub(Math.min(span, tAt(e.clientX)));
  };

  const startKey = (e: React.PointerEvent, index: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect({ kind: 'key', index });
    if (locked) return;
    // Between its neighbours, inside its shot.
    const shot = KotOR.shotOfKey(shots, index)!;
    const prev = index > shot.first ? keys[index - 1] : undefined;
    const next = index < shot.last ? keys[index + 1] : undefined;
    drag.current = {
      kind: 'key', index, id: nextDrag++, startX: e.clientX, moved: false, grab: 0, pps,
      min: Math.max(shot.start, prev ? prev.t + (prev.t === keys[index].t ? 0 : 0.05) : 0),
      max: Math.min(shot.end, next ? next.t - (next.t === keys[index].t ? 0 : 0.05) : shot.end),
    };
  };

  const startCue = (e: React.PointerEvent, index: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect({ kind: 'cue', index });
    if (locked) return;
    // A locked lane's cue is only picked, and the playhead goes to it.
    if (KotOR.isLaneLocked(track, KotOR.cueLaneId(cues[index]))) { onScrub(cues[index].t); return; }
    // A cue past the end of the take would never run.
    const max = end === Infinity ? span * 4 : end;
    drag.current = { kind: 'cue', index, id: nextDrag++, startX: e.clientX, moved: false, grab: tAt(e.clientX) - cues[index].t, pps, min: 0, max: Math.max(max, cues[index].t) };
  };

  /** Enter or Space on a focused key, cue or shot (a click with no pointer). */
  const pick = (e: React.MouseEvent, kind: 'key' | 'cue' | 'shot', index: number, t: number) => {
    if (e.detail !== 0) return;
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
      return { index, cue, label, detail, seconds, start: x(cue.t), width: seconds === undefined ? cueWidth(label, detail) + 4 : Math.max(MIN_TIMED_WIDTH, seconds * pps) };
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

  const gameCamera = track?.camera === 'game';
  const cameraHint = !track ? 'No track loaded'
    : gameCamera ? 'Filmed by the game\u2019s own camera'
    : 'No shots yet. Frame one with the fly camera (F8), then press Shot.';

  return (
    <div className={`mtl${locked ? ' is-locked' : ''}`}>
      <div className="mtl-scroll" ref={scrollRef}
        onScroll={(e) => { if (overRef.current) overRef.current.style.transform = `translateX(${-e.currentTarget.scrollLeft}px)`; }}>
        <div className="mtl-content" style={{ width: GUTTER + width }} onPointerLeave={() => setHoverT(null)}>
          <div className="mtl-row is-ruler">
            <div className="mtl-corner">
              <IconButton title="Zoom out (Ctrl + wheel)" onClick={() => zoomBy(1 / ZOOM_STEP)} disabled={!zoomed}><IconMinus size={12} /></IconButton>
              <button type="button" className="mbtn mbtn-ghost mbtn-sm" title="Show the whole track" onClick={() => setZoom(null)} disabled={!zoomed}>Fit</button>
              <IconButton title="Zoom in (Ctrl + wheel)" onClick={() => zoomBy(ZOOM_STEP)} disabled={!track || pps >= maxPps * 0.999}><IconPlus size={12} /></IconButton>
            </div>
            <div className="mtl-ruler" onPointerDown={(e) => startScrub(e)} onPointerMove={onHover} onContextMenu={(e) => menuAt(e, { kind: 'rest', t: menuT(e) })}>{ticks}</div>
          </div>

          <div className="mtl-row">
            <div className="mtl-label"><span className="mtl-swatch is-camera" /><span className="mtl-name">Camera</span>
              {!gameCamera && <em>{shots.length} shot{shots.length === 1 ? '' : 's'}</em>}
            </div>
            <div className="mtl-lane is-camera" onPointerDown={(e) => startScrub(e)} onPointerMove={onHover} onContextMenu={(e) => menuAt(e, { kind: 'camera', t: menuT(e) })}>
              {!keys.length && <div className="mtl-empty" style={{ width: view }}>{cameraHint}</div>}
              {shots.map((shot) => {
                const left = x(shot.start);
                const w = Math.max(6, x(shot.end) - left);
                const active = KotOR.shotAt(shots, time) === shot;
                const picked = selection?.kind === 'shot' && selection.index === shot.index;
                const title = `${shotTitle(shot)} \u00b7 ${(shot.end - shot.start).toFixed(2)} s`;
                return (
                  <button type="button" key={shot.index} className={`mtl-clip${active ? ' is-active' : ''}${picked ? ' is-selected' : ''}`} style={{ left, width: w }}
                    title={title} aria-label={title} aria-pressed={picked}
                    onPointerDown={(e) => startScrub(e, shot.index)}
                    onContextMenu={(e) => menuAt(e, { kind: 'shot', index: shot.index, t: menuT(e) })}
                    onClick={(e) => pick(e, 'shot', shot.index, shot.start)}>
                    {w > 44 && <span className="mtl-clip-label">{shotTitle(shot)}<em>{(shot.end - shot.start).toFixed(1)}s</em></span>}
                  </button>
                );
              })}
              {KotOR.shownKeys(track).map((i, n) => {
                const key = keys[i];
                const selected = selection?.kind === 'key' && selection.index === i;
                // Two keys on a cut are drawn one above the other.
                const isCutIn = i > 0 && Math.abs(key.t - keys[i - 1].t) <= 1e-6;
                const title = `Key ${n + 1} \u00b7 ${key.t.toFixed(2)}s \u00b7 ${key.ease ?? 'linear'} \u00b7 ${Math.round(key.fov ?? 55)}\u00b0`;
                return (
                  <button
                    type="button"
                    key={i}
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
            </div>
          </div>

          {lanes.map(({ lane, items, rows, height }, at) => {
            const { name, title } = laneTitle(lane, track, names);
            const picked = selection?.kind === 'lane' && selection.id === lane.id;
            const held = laneDrag.current?.moved && laneDrag.current.laneId === lane.id;
            return (
              <div key={lane.id} data-lane={lane.id} className={`mtl-row${lane.muted ? ' is-muted' : ''}${lane.locked ? ' is-lane-locked' : ''}${picked ? ' is-picked' : ''}${held ? ' is-held' : ''}`}>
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
                <div className="mtl-lane" style={{ height }} onPointerDown={(e) => startScrub(e)} onPointerMove={onHover} onContextMenu={(e) => menuAt(e, { kind: 'lane', lane, t: menuT(e) })}>
                  {items.map(({ index, cue, label, detail, seconds, start, width: w }, n) => {
                    const selected = selection?.kind === 'cue' && selection.index === index;
                    const problems = KotOR.cueProblems(cue, track);
                    return (
                      <button
                        type="button"
                        key={index}
                        className={`mtl-cue cue-${cue.type}${selected ? ' is-selected' : ''}${problems.length ? ' is-invalid' : ''}${seconds === undefined ? '' : ' is-timed'}`}
                        style={{ left: start, top: 5 + rows[n] * CUE_ROW, width: seconds === undefined ? undefined : w }}
                        title={`${KotOR.CUE_INFO[cue.type].label} at ${cue.t.toFixed(2)} s${detail ? ` \u00b7 ${detail}` : ''}${seconds === undefined ? '' : ` \u00b7 plays for ${seconds.toFixed(2)} s`}${problems.length ? ` \u00b7 needs fixing: ${problems.join('; ')}` : ''}`}
                        onPointerDown={(e) => startCue(e, index)}
                        onContextMenu={(e) => menuAt(e, { kind: 'cue', index })}
                        onClick={(e) => pick(e, 'cue', index, cue.t)}
                      >
                        <span className="mtl-cue-name">{label}</span>
                        {detail && <span className="mtl-cue-detail">{detail}</span>}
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
            <div className="mtl-lane" onPointerDown={(e) => startScrub(e)} onPointerMove={onHover} onContextMenu={(e) => menuAt(e, { kind: 'rest', t: menuT(e) })}>
              {track && !lanes.length && <div className="mtl-empty" style={{ width: view }}>No cues yet. Right-click here, or press Add, to make something happen in the scene.</div>}
            </div>
          </div>

        </div>
      </div>

      <div className="mtl-over">
        <div className="mtl-over-content" ref={overRef} style={{ width }}>
          {duration >= 1 && <span className="mtl-end" style={{ left: x(duration) }} />}
          {hoverT !== null && !locked && <span className="mtl-hover" style={{ left: x(Math.min(span, hoverT)) }}><span>{Math.min(span, hoverT).toFixed(2)}</span></span>}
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
