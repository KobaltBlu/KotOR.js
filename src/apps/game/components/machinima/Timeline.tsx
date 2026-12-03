import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CameraKey, MachinimaCue, MachinimaTrack } from "@apps/game/KotOR";

/**
 * The machinima timeline: a ruler, the camera lane (one clip per shot, split
 * at cuts, with its keys as diamonds) and the cue lane, under one playhead.
 * Drag on the ruler or an empty lane to scrub; drag a key to retime it.
 */

export type Selection = { kind: 'key' | 'cue'; index: number } | null;

export interface Shot { index: number; first: number; last: number; start: number; end: number }

const CUT_EPSILON = 1e-6;
const GUTTER = 112;
const PAD = 14;

/** Split the keys into shots at cuts (a key that shares the next key's time). */
export function shotsOf(keys: readonly CameraKey[]): Shot[] {
  const shots: Shot[] = [];
  if (!keys.length) return shots;
  let first = 0;
  for (let i = 0; i < keys.length; i++) {
    const next = keys[i + 1];
    if (!next || next.t - keys[i].t <= CUT_EPSILON) {
      shots.push({ index: shots.length, first, last: i, start: keys[first].t, end: keys[i].t });
      first = i + 1;
    }
  }
  return shots;
}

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
  timeScale: 'Speed', fade: 'Fade', letterbox: 'Bars', lookAtTag: 'Look',
  script: 'Script', cast: 'Cast', attack: 'Attack', use: 'Use', conversation: 'Scene',
};

function cueDetail(cue: MachinimaCue): string {
  switch (cue.type) {
    case 'timeScale': return `×${cue.value}`;
    case 'fade': return cue.dir;
    case 'letterbox': return cue.aspect ? `${cue.aspect}:1` : 'off';
    case 'lookAtTag': return cue.tag ?? 'keys';
    default: return 'tag' in cue ? String(cue.tag) : '';
  }
}

interface TimelineProps {
  track: MachinimaTrack | null;
  time: number;
  duration: number;
  selection: Selection;
  locked: boolean;
  onSelect: (selection: Selection) => void;
  onScrub: (t: number) => void;
  onRetime: (index: number, t: number) => void;
}

export const Timeline: React.FC<TimelineProps> = ({ track, time, duration, selection, locked, onSelect, onScrub, onRetime }) => {
  const areaRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hoverT, setHoverT] = useState<number | null>(null);
  const drag = useRef<{ kind: 'scrub' | 'key'; index: number; startX: number; moved: boolean; min: number; max: number } | null>(null);

  useLayoutEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(120, el.clientWidth));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const keys = track?.cameraKeys ?? [];
  const cues = track?.cues ?? [];
  const span = duration > 0 ? duration : 10;
  const usable = width - PAD * 2;
  const pps = usable / span;
  const x = (t: number) => PAD + t * pps;
  const tAt = (clientX: number) => {
    const rect = areaRef.current!.getBoundingClientRect();
    return Math.max(0, Math.min(span, (clientX - rect.left - PAD) / pps));
  };

  // Keys are edited in place, so this is worked out on every render (it is cheap).
  const shots = shotsOf(keys);

  const ticks = useMemo(() => {
    const step = TICK_STEPS.find((s) => s * pps >= 64) ?? TICK_STEPS[TICK_STEPS.length - 1];
    const minor = step / (step >= 1 && step % 5 === 0 ? 5 : 4);
    const major: number[] = [];
    const small: number[] = [];
    for (let t = 0; t <= span + 1e-6; t += minor) {
      const r = Math.round(t / minor) * minor;
      if (Math.abs(r / step - Math.round(r / step)) < 1e-6) major.push(r); else small.push(r);
    }
    return { step, major, small };
  }, [pps, span]);

  // Pointer handling: scrub from the ruler / lanes, retime from a key.
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      if (d.kind === 'scrub') { onScrub(tAt(e.clientX)); return; }
      if (!d.moved && Math.abs(e.clientX - d.startX) < 3) return;
      d.moved = true;
      const t = Math.round(Math.max(d.min, Math.min(d.max, tAt(e.clientX))) * 100) / 100;
      onRetime(d.index, t);
      onScrub(t);
    };
    const up = () => {
      const d = drag.current;
      drag.current = null;
      if (d?.kind === 'key' && !d.moved && keys[d.index]) onScrub(keys[d.index].t);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
  });

  const startScrub = (e: React.PointerEvent) => {
    if (locked || !keys.length || e.button !== 0) return;
    e.preventDefault();
    drag.current = { kind: 'scrub', index: -1, startX: e.clientX, moved: false, min: 0, max: span };
    onSelect(null);
    onScrub(tAt(e.clientX));
  };

  const startKey = (e: React.PointerEvent, index: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    onSelect({ kind: 'key', index });
    if (locked) return;
    const prev = keys[index - 1];
    const next = keys[index + 1];
    drag.current = {
      kind: 'key', index, startX: e.clientX, moved: false,
      min: prev ? prev.t + (prev.t === keys[index].t ? 0 : 0.05) : 0,
      max: next ? next.t - (next.t === keys[index].t ? 0 : 0.05) : span * 4,
    };
  };

  const onHover = (e: React.PointerEvent) => { if (keys.length) setHoverT(tAt(e.clientX)); };

  const playX = x(Math.min(time, span));
  const empty = !keys.length;

  return (
    <div className={`mtl${locked ? ' is-locked' : ''}`}>
      <div className="mtl-gutter" style={{ width: GUTTER }}>
        <div className="mtl-gutter-ruler" />
        <div className="mtl-lane-label"><span className="mtl-swatch cam" />Camera<em>{shots.length} shot{shots.length === 1 ? '' : 's'}</em></div>
        <div className="mtl-lane-label"><span className="mtl-swatch cue" />Cues<em>{cues.length}</em></div>
      </div>

      <div
        className="mtl-area"
        ref={areaRef}
        onPointerDown={startScrub}
        onPointerMove={onHover}
        onPointerLeave={() => setHoverT(null)}
      >
        <div className="mtl-ruler">
          {ticks.small.map((t) => <span key={`s${t}`} className="mtl-tick minor" style={{ left: x(t) }} />)}
          {ticks.major.map((t) => (
            <span key={`m${t}`} className="mtl-tick major" style={{ left: x(t) }}>
              <span className="mtl-tick-label">{ticks.step < 1 ? t.toFixed(ticks.step < 0.5 ? 2 : 1) : timecode(t)}</span>
            </span>
          ))}
          {duration > 0 && <span className="mtl-end" style={{ left: x(duration) }} />}
        </div>

        <div className="mtl-lane cam">
          {empty && <div className="mtl-empty">No camera keys. Frame a shot with the fly camera (F8), then add a key.</div>}
          {shots.map((shot) => {
            const left = x(shot.start);
            const w = Math.max(6, x(shot.end) - left);
            const active = time >= shot.start - 1e-6 && time <= shot.end + 1e-6;
            return (
              <div key={shot.index} className={`mtl-clip${active ? ' is-active' : ''}`} style={{ left, width: w }}>
                {w > 70 && <span className="mtl-clip-label">Shot {shot.index + 1}<em>{(shot.end - shot.start).toFixed(1)}s</em></span>}
              </div>
            );
          })}
          {keys.map((key, i) => {
            const selected = selection?.kind === 'key' && selection.index === i;
            const isCutIn = i > 0 && key.t - keys[i - 1].t <= CUT_EPSILON;
            return (
              <button
                type="button"
                key={i}
                className={`mtl-key ease-${key.ease ?? 'linear'}${selected ? ' is-selected' : ''}${isCutIn ? ' is-cut-in' : ''}`}
                style={{ left: x(key.t) }}
                title={`Key ${i + 1} · ${key.t.toFixed(2)}s · ${key.ease ?? 'linear'} · ${Math.round(key.fov ?? 55)}°`}
                onPointerDown={(e) => startKey(e, i)}
              />
            );
          })}
          {shots.slice(1).map((shot) => <span key={`cut${shot.index}`} className="mtl-cut" style={{ left: x(shot.start) }} title="Cut" />)}
        </div>

        <div className="mtl-lane cue">
          {cues.map((cue, i) => {
            const selected = selection?.kind === 'cue' && selection.index === i;
            return (
              <button
                type="button"
                key={i}
                className={`mtl-cue cue-${cue.type}${selected ? ' is-selected' : ''}`}
                style={{ left: x(cue.t) }}
                title={JSON.stringify(cue)}
                onPointerDown={(e) => { e.stopPropagation(); onSelect({ kind: 'cue', index: i }); if (!locked) onScrub(cue.t); }}
              >
                <span className="mtl-cue-name">{CUE_LABEL[cue.type]}</span>
                <span className="mtl-cue-detail">{cueDetail(cue)}</span>
              </button>
            );
          })}
        </div>

        {hoverT !== null && !locked && <span className="mtl-hover" style={{ left: x(hoverT) }}><span>{hoverT.toFixed(2)}</span></span>}
        {!empty && (
          <span className="mtl-playhead" style={{ transform: `translateX(${playX}px)` }}>
            <span className="mtl-playhead-head" />
          </span>
        )}
      </div>
    </div>
  );
};
