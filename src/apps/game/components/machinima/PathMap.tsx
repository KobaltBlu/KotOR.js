import React, { useCallback, useEffect, useRef } from "react";
import * as KotOR from "@apps/game/KotOR";
import type { MachinimaTrack, PlanBounds, PlanSegment, PlanView } from "@apps/game/KotOR";
import type { Selection } from "./Timeline";

/**
 * The camera track from above: the walkable floor, the path the camera
 * flies, each key and where it looks, the camera at the playhead, the camera
 * on screen now, and the party. North (+y) is up.
 *
 * Click a key to select it and hold the camera there; drag it to move it
 * (height stays), or drag the handle at the tip of its view to turn it.
 * Wheel zooms, dragging empty floor pans, double-click fits.
 */

const Director = () => KotOR.Machinima;

const COLORS = {
  floor: 'rgba(235, 231, 223, 0.10)',
  floorEdge: 'rgba(235, 231, 223, 0.05)',
  grid: 'rgba(255, 255, 255, 0.035)',
  path: '#e6b450',
  jump: 'rgba(230, 180, 80, 0.55)',
  key: '#e6b450',
  keyInk: '#1a1408',
  selected: '#ffffff',
  playhead: '#5ccbff',
  view: '#5fd39b',
  party: '#c592f0',
  leader: '#ebe7df',
  text: '#a3a7b0',
};

const KEY_RADIUS = 8;
const HIT_RADIUS = 11;
const DRAG_THRESHOLD = 3;
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 400;
const WEDGE = 26;
/** The turn handle sits this far out along the selected key's view. */
const HANDLE = WEDGE + 12;
const SCALE_STEPS = [0.5, 1, 2, 5, 10, 20, 50, 100, 200];

interface View { x: number; y: number; scale: number }

export interface PathMapProps {
  track: MachinimaTrack | null;
  /** Bumps on every track edit, so the path is sampled again. */
  revision: number;
  time: number;
  selection: Selection;
  /** The director holds the camera on the track (show the playhead camera). */
  holding: boolean;
  onSelectKey: (index: number) => void;
  /** A key dragged to a new spot (x, y in world units); called while dragging. */
  onMoveKey: (index: number, x: number, y: number) => void;
  /** A key turned to face `heading` from above (radians from +x); called while dragging its handle. */
  onTurnKey: (index: number, heading: number) => void;
}

function wedge(ctx: CanvasRenderingContext2D, sx: number, sy: number, heading: number, fov: number, length: number) {
  // Screen y runs down, world y up: flip the angle.
  const a = -heading;
  const half = Math.min(Math.PI * 0.95, fov) / 2;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.arc(sx, sy, length, a - half, a + half);
  ctx.closePath();
}

export const PathMap: React.FC<PathMapProps> = ({ track, revision, time, selection, holding, onSelectKey, onMoveKey, onTurnKey }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef<View | null>(null);
  const size = useRef({ width: 0, height: 0 });
  const drag = useRef<{ kind: 'pan' | 'key' | 'turn'; index: number; startX: number; startY: number; moved: boolean; viewX: number; viewY: number } | null>(null);
  const path = useRef<{ revision: number; segments: PlanSegment[] }>({ revision: -1, segments: [] });
  const floor = useRef<{ data: Float32Array | null; path: Path2D | null }>({ data: null, path: null });
  /** What the view was last framed for: a new area, track or first key frames it again. */
  const framed = useRef('');
  // Latest props for the draw loop (it runs every frame, outside React).
  const props = useRef({ track, time, selection, holding });
  props.current = { track, time, selection, holding };

  const keys = track?.cameraKeys ?? [];

  const toScreen = (v: View, x: number, y: number): [number, number] => [
    size.current.width / 2 + (x - v.x) * v.scale,
    size.current.height / 2 - (y - v.y) * v.scale,
  ];
  const toWorld = (v: View, sx: number, sy: number): [number, number] => [
    v.x + (sx - size.current.width / 2) / v.scale,
    v.y - (sy - size.current.height / 2) / v.scale,
  ];

  /** Where the selected key's turn handle is on screen (none for a key aimed at a tag). */
  const handleOf = (v: View, sel: Selection, list: MachinimaTrack['cameraKeys']) => {
    if (sel?.kind !== 'key' || !list[sel.index]) return null;
    const k = list[sel.index];
    if ('tag' in (k.look as object)) return null;
    const heading = KotOR.keyHeading(k);
    if (heading === undefined) return null;
    const [kx, ky] = toScreen(v, k.pos[0], k.pos[1]);
    return { index: sel.index, kx, ky, x: kx + Math.cos(-heading) * HANDLE, y: ky + Math.sin(-heading) * HANDLE };
  };

  /** Frame the keys and the path with the controlled character, or the character alone (about 30 m across). */
  const fit = useCallback(() => {
    const { width, height } = size.current;
    if (!width || !height) return;
    const segments = path.current.segments;
    let b: PlanBounds | undefined;
    for (const s of segments) b = KotOR.boundsOf(s.points, b);
    for (const k of props.current.track?.cameraKeys ?? []) b = KotOR.boundsOf([k.pos[0], k.pos[1]], b);
    const empty = !b;
    const leader = Director().planParty().find((m) => m.leader);
    if (leader) b = KotOR.boundsOf([leader.x, leader.y], b);
    if (!b) b = KotOR.boundsOf(floor.current.data ?? []);
    if (!b) { view.current = { x: 0, y: 0, scale: 10 }; return; }
    // At least 16 m across (30 m around the character alone), with a margin.
    const least = empty ? 30 : 16;
    const spanX = Math.max(least, b.maxX - b.minX);
    const spanY = Math.max(least, b.maxY - b.minY);
    const scale = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.min((width - 48) / spanX, (height - 48) / spanY)));
    view.current = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, scale };
  }, []);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const { width, height } = size.current;
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    const { track: tr, time: t, selection: sel, holding: hold } = props.current;

    // Sample the path again after an edit (and once the floor loads).
    const data = Director().planFloor();
    if (data !== floor.current.data) {
      const p = new Path2D();
      for (let i = 0; i + 5 < data.length; i += 6) {
        p.moveTo(data[i], data[i + 1]);
        p.lineTo(data[i + 2], data[i + 3]);
        p.lineTo(data[i + 4], data[i + 5]);
        p.closePath();
      }
      floor.current = { data, path: data.length ? p : null };
      framed.current = '';
    }
    const frame = `${tr?.name ?? ''}:${(tr?.cameraKeys.length ?? 0) > 0}:${Director().planParty().length > 0}`;
    if (!view.current || frame !== framed.current) { framed.current = frame; fit(); }
    const v = view.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    if (!v) return;

    // Floor, drawn in world units.
    if (floor.current.path) {
      ctx.save();
      ctx.translate(width / 2, height / 2);
      ctx.scale(v.scale, -v.scale);
      ctx.translate(-v.x, -v.y);
      ctx.fillStyle = COLORS.floor;
      ctx.fill(floor.current.path);
      ctx.lineWidth = 1 / v.scale;
      ctx.strokeStyle = COLORS.floorEdge;
      ctx.stroke(floor.current.path);
      ctx.restore();
    }

    // Path.
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const seg of path.current.segments) {
      ctx.beginPath();
      for (let i = 0; i + 1 < seg.points.length; i += 2) {
        const [sx, sy] = toScreen(v, seg.points[i], seg.points[i + 1]);
        if (i === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.setLineDash(seg.jump ? [4, 5] : []);
      ctx.lineWidth = seg.jump ? 1.5 : 2.5;
      ctx.strokeStyle = seg.jump ? COLORS.jump : COLORS.path;
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Party.
    for (const m of Director().planParty()) {
      const [sx, sy] = toScreen(v, m.x, m.y);
      ctx.beginPath();
      ctx.arc(sx, sy, m.leader ? 5 : 4, 0, Math.PI * 2);
      ctx.fillStyle = m.leader ? COLORS.leader : COLORS.party;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.lineTo(sx + Math.cos(-m.heading) * 9, sy + Math.sin(-m.heading) * 9);
      ctx.strokeStyle = m.leader ? COLORS.leader : COLORS.party;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // The camera on screen now (when the track does not hold it).
    const cam = hold ? null : Director().planView();
    if (cam) drawCamera(ctx, toScreen(v, cam.x, cam.y), cam, COLORS.view);

    // Keys, with where each looks.
    const list = tr?.cameraKeys ?? [];
    // Keys trimmed off their shot are not on the map either.
    KotOR.shownKeys(tr).forEach((i, n) => {
      const k = list[i];
      const [sx, sy] = toScreen(v, k.pos[0], k.pos[1]);
      const heading = KotOR.keyHeading(k, Director().resolveTag);
      const selected = sel?.kind === 'key' && sel.index === i;
      if (heading !== undefined) {
        wedge(ctx, sx, sy, heading, Director().planFov(k.fov), WEDGE);
        ctx.fillStyle = selected ? 'rgba(255, 255, 255, 0.16)' : 'rgba(230, 180, 80, 0.14)';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(sx, sy, KEY_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = selected ? COLORS.selected : COLORS.key;
      ctx.fill();
      ctx.fillStyle = COLORS.keyInk;
      ctx.font = '600 9px Inter, "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(n + 1), sx, sy + 0.5);
    });

    // The turn handle on the selected key.
    const turn = handleOf(v, sel, list);
    if (turn) {
      ctx.beginPath();
      ctx.moveTo(turn.kx, turn.ky);
      ctx.lineTo(turn.x, turn.y);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(turn.x, turn.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = COLORS.selected;
      ctx.fill();
      ctx.strokeStyle = COLORS.keyInk;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // The camera at the playhead.
    const head = list.length ? Director().planPlayhead(t) : null;
    if (head) drawCamera(ctx, toScreen(v, head.x, head.y), head, COLORS.playhead);

    // Scale bar.
    const target = 70 / v.scale;
    const step = SCALE_STEPS.find((s) => s >= target) ?? SCALE_STEPS[SCALE_STEPS.length - 1];
    const px = step * v.scale;
    ctx.strokeStyle = COLORS.text;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(10, height - 12); ctx.lineTo(10, height - 8); ctx.lineTo(10 + px, height - 8); ctx.lineTo(10 + px, height - 12);
    ctx.stroke();
    ctx.fillStyle = COLORS.text;
    ctx.font = '10px Inter, "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(`${step} m`, 14 + px, height - 5);
  }, [fit]);

  // Resample the path when the track changes.
  useEffect(() => {
    path.current = { revision, segments: KotOR.samplePath(track, Director().resolveTag) };
  }, [track, revision]);

  // Size to the card, and draw every frame (the cameras and party move).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(([entry]) => {
      const first = !size.current.width;
      size.current = { width: entry.contentRect.width, height: entry.contentRect.height };
      if (first) fit();
    });
    observer.observe(canvas);
    let raf = 0;
    const tick = () => { draw(); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => { observer.disconnect(); cancelAnimationFrame(raf); };
  }, [draw, fit]);

  // Wheel zoom around the cursor; never reaches the game (the fly speed).
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const v = view.current;
      if (!v) return;
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const [wx, wy] = toWorld(v, sx, sy);
      const scale = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, v.scale * Math.pow(1.0015, -e.deltaY)));
      // Keep the point under the cursor in place.
      view.current = {
        scale,
        x: wx - (sx - size.current.width / 2) / scale,
        y: wy + (sy - size.current.height / 2) / scale,
      };
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  const keyAt = (sx: number, sy: number): number => {
    const v = view.current;
    if (!v) return -1;
    let best = -1;
    let bestD = HIT_RADIUS;
    // Topmost (last drawn) first.
    for (const i of KotOR.shownKeys(track).reverse()) {
      const [kx, ky] = toScreen(v, keys[i].pos[0], keys[i].pos[1]);
      const d = Math.hypot(kx - sx, ky - sy);
      if (d < bestD) { best = i; bestD = d; }
    }
    return best;
  };

  const local = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return [e.clientX - rect.left, e.clientY - rect.top];
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || !view.current) return;
    e.stopPropagation();
    const [sx, sy] = local(e);
    const handle = handleOf(view.current, props.current.selection, keys);
    const onHandle = !!handle && Math.hypot(handle.x - sx, handle.y - sy) < HIT_RADIUS;
    const index = onHandle ? handle!.index : keyAt(sx, sy);
    try { (e.target as Element).setPointerCapture(e.pointerId); } catch { /* no live pointer (a synthetic event) */ }
    drag.current = { kind: onHandle ? 'turn' : index >= 0 ? 'key' : 'pan', index, startX: sx, startY: sy, moved: false, viewX: view.current.x, viewY: view.current.y };
    if (index >= 0) onSelectKey(index);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const v = view.current;
    if (!d || !v) {
      if (canvasRef.current) {
        const [sx, sy] = local(e);
        const handle = handleOf(view.current!, props.current.selection, keys);
        const onHandle = !!handle && Math.hypot(handle.x - sx, handle.y - sy) < HIT_RADIUS;
        canvasRef.current.style.cursor = onHandle ? 'crosshair' : keyAt(sx, sy) >= 0 ? 'grab' : 'default';
      }
      return;
    }
    const [sx, sy] = local(e);
    if (!d.moved && Math.hypot(sx - d.startX, sy - d.startY) < DRAG_THRESHOLD) return;
    d.moved = true;
    if (d.kind === 'pan') {
      view.current = { ...v, x: d.viewX - (sx - d.startX) / v.scale, y: d.viewY + (sy - d.startY) / v.scale };
    } else if (d.kind === 'turn') {
      const k = keys[d.index];
      if (!k) return;
      const [kx, ky] = toScreen(v, k.pos[0], k.pos[1]);
      if (Math.hypot(sx - kx, sy - ky) > 4) onTurnKey(d.index, Math.atan2(-(sy - ky), sx - kx));
    } else {
      const [wx, wy] = toWorld(v, sx, sy);
      onMoveKey(d.index, wx, wy);
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    drag.current = null;
    try { (e.target as Element).releasePointerCapture?.(e.pointerId); } catch { /* not captured */ }
  };

  return (
    <canvas
      ref={canvasRef}
      className="mmap-canvas"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => fit()}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
};

function drawCamera(ctx: CanvasRenderingContext2D, [sx, sy]: [number, number], cam: PlanView, color: string) {
  wedge(ctx, sx, sy, cam.heading, cam.fov, WEDGE + 8);
  ctx.fillStyle = color + '2e';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(sx, sy, 4, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}
