import React, { useRef, useState } from "react";
import * as KotOR from "@apps/game/KotOR";
import type { HeightRange, MachinimaSequence } from "@apps/game/KotOR";


/**
 * How high the camera is, beside the map: each key at its height, with the
 * controlled character standing on their floor to judge it by. Drag a key up
 * or down to raise or lower it; the arrow keys move the selected one.
 */

export interface HeightScaleProps {
  sequence: MachinimaSequence | null;
  /** The key that is picked, if it is the only thing. */
  picked: string | undefined;
  /** The camera's height at the playhead, or the one on screen now. */
  cameraZ: number | undefined;
  holding: boolean;
  /** Where the controlled character stands. */
  floorZ: number | undefined;
  height: number;
  disabled?: boolean;
  onSelectKey: (id: string) => void;
  /** A key raised or lowered to `z`; called while dragging, with that drag's number. */
  onRaiseKey: (id: string, z: number, drag?: number) => void;
}

const WIDTH = 76;
const PAD = 14;
const RADIUS = 7;
const DRAG_THRESHOLD = 3;
/** Where the keys' column starts, and how far apart keys at one height are put. */
const COLUMN = 44;
const LANE = 11;
const LANES = 3;
/** About as tall as a person. */
const PERSON = 1.8;
const STEP = 0.1;
const BIG_STEP = 1;
let drags = 0;

export const HeightScale: React.FC<HeightScaleProps> = ({ sequence, picked, cameraZ, holding, floorZ, height, disabled, onSelectKey, onRaiseKey }) => {
  const drag = useRef<{ id: string; n: number; startY: number; startZ: number; perPixel: number; moved: boolean } | null>(null);
  /** The scale stays put while a key is dragged, or it would run from under the pointer. */
  const [held, setHeld] = useState<HeightRange | null>(null);

  const keys = KotOR.shownKeys(sequence);
  const range = held ?? KotOR.heightRange([
    ...keys.map(({ key }) => key.pos[2]),
    ...(floorZ === undefined ? [] : [floorZ, floorZ + PERSON]),
    ...(keys.length || cameraZ === undefined ? [] : [cameraZ]),
  ]);
  const perPixel = (range.max - range.min) / Math.max(1, height - PAD * 2);
  const yOf = (z: number) => PAD + (range.max - z) / perPixel;
  const inside = (z: number) => Math.max(PAD - 6, Math.min(height - PAD + 6, yOf(z)));

  const marks: number[] = [];
  for (let z = Math.ceil(range.min / range.step) * range.step; z <= range.max + 1e-6; z += range.step) marks.push(Math.round(z * 10) / 10);

  // Keys at much the same height sit side by side.
  const placed: Array<{ y: number; lane: number }> = [];
  const dots = keys.map(({ key }, n) => {
    const y = inside(key.pos[2]);
    let lane = 0;
    while (lane < LANES - 1 && placed.some((p) => p.lane === lane && Math.abs(p.y - y) < RADIUS * 2)) lane++;
    placed.push({ y, lane });
    return { key, n, y, x: COLUMN + lane * LANE };
  });
  // The picked one last, so it is on top.
  dots.sort((a, b) => Number(a.key.id === picked) - Number(b.key.id === picked));

  const onPointerDown = (e: React.PointerEvent, id: string, z: number) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    onSelectKey(id);
    if (disabled) return;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* no live pointer (a synthetic event) */ }
    drag.current = { id, n: ++drags, startY: e.clientY, startZ: z, perPixel, moved: false };
    setHeld(range);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const by = d.startY - e.clientY;
    if (!d.moved && Math.abs(by) < DRAG_THRESHOLD) return;
    d.moved = true;
    // Shift for fine moves.
    onRaiseKey(d.id, d.startZ + by * d.perPixel * (e.shiftKey ? 0.2 : 1), d.n);
  };
  const onPointerUp = () => { drag.current = null; setHeld(null); };

  const onKeyDown = (e: React.KeyboardEvent, id: string, z: number) => {
    const by = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    if (!by || disabled) return;
    e.preventDefault();
    e.stopPropagation();
    onRaiseKey(id, z + by * (e.shiftKey ? BIG_STEP : STEP));
  };

  return (
    <svg className="mheight" width={WIDTH} height={height} role="group" aria-label="Camera height">
      {marks.map((z) => (
        <g key={z}>
          <line x1={26} x2={WIDTH - 4} y1={yOf(z)} y2={yOf(z)} className="mheight-mark" />
          <text x={22} y={yOf(z) + 3} textAnchor="end" className="mheight-label">{z}</text>
        </g>
      ))}
      {floorZ !== undefined && (
        <g className="mheight-person">
          <title>Your character</title>
          <line x1={26} x2={WIDTH - 4} y1={inside(floorZ)} y2={inside(floorZ)} />
          <rect x={29} y={yOf(floorZ + PERSON)} width={4} height={Math.max(2, yOf(floorZ) - yOf(floorZ + PERSON))} rx={2} />
        </g>
      )}
      {cameraZ !== undefined && <line x1={26} x2={WIDTH - 4} y1={inside(cameraZ)} y2={inside(cameraZ)} className={holding ? 'mheight-head' : 'mheight-view'} />}
      {dots.map(({ key, n, x, y }) => (
        <g key={key.id}
          className={`mheight-key${key.id === picked ? ' is-picked' : ''}${disabled ? ' is-locked' : ''}`}
          role="slider" tabIndex={0} aria-orientation="vertical" aria-label={`Height of key ${n + 1}`}
          aria-valuenow={key.pos[2]} aria-valuemin={range.min} aria-valuemax={range.max} aria-valuetext={`${key.pos[2].toFixed(2)} metres`}
          onPointerDown={(e) => onPointerDown(e, key.id, key.pos[2])} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
          onFocus={() => { if (key.id !== picked && !drag.current) onSelectKey(key.id); }}
          onKeyDown={(e) => onKeyDown(e, key.id, key.pos[2])}>
          <title>{`Key ${n + 1}: ${key.pos[2].toFixed(2)} m. Drag up or down (Shift for fine moves)`}</title>
          <circle cx={x} cy={y} r={RADIUS + 4} className="mheight-hit" />
          <circle cx={x} cy={y} r={RADIUS} />
          <text x={x} y={y + 3} textAnchor="middle">{n + 1}</text>
        </g>
      ))}
    </svg>
  );
};
