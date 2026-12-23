import type { ImageClip, OverlayDrift, OverlayMove, OverlayMoveType, TitleClip } from "@engine/machinima/MachinimaSequence";
import type { SpriteMotion } from "@engine/render/gpu/GpuPictureLayers";

/**
 * How titles and images move: a way in, a way out, and a slow drift for as
 * long as they are up. All of it comes from the time alone.
 *
 * @file titleMotion.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export const OVERLAY_MOVES: ReadonlyArray<{ id: OverlayMoveType; label: string; in: string; out: string; /** It looks best with a fade alongside. */ fades?: true; /** It has a side to come from or go to. */ sides?: true; /** Only for words. */ words?: true }> = [
  { id: 'slide', label: 'Slide', in: 'In from the side of the picture', out: 'Off to the side of the picture', sides: true },
  { id: 'rise', label: 'Rise', in: 'Up a little into its place', out: 'Up a little from its place', fades: true },
  { id: 'zoom', label: 'Zoom', in: 'Grows into its place', out: 'Grows as it goes', fades: true },
  { id: 'type', label: 'Type', in: 'Letter by letter', out: 'Letter by letter, from the end', words: true },
  { id: 'wipe', label: 'Wipe', in: 'Uncovered from one side', out: 'Covered from one side', sides: true },
];

export const DRIFTS: ReadonlyArray<{ id: OverlayDrift['type']; label: string; hint: string }> = [
  { id: 'zoomIn', label: 'Zoom in', hint: 'Slowly nearer' }, { id: 'zoomOut', label: 'Zoom out', hint: 'Slowly further away' },
  { id: 'left', label: 'Left', hint: 'Slowly to the left' }, { id: 'right', label: 'Right', hint: 'Slowly to the right' },
  { id: 'up', label: 'Up', hint: 'Slowly up' }, { id: 'down', label: 'Down', hint: 'Slowly down' },
];

/** Seconds a move takes when it is picked. */
export const MOVE_SECONDS = 0.6;
/** How far a drift goes when that is left out: a part of its size, or of the picture. */
export const DRIFT_AMOUNT = 0.06;
export const MAX_DRIFT_AMOUNT = 0.5;

const RISE = 0.07;
const ZOOM = 0.2;
/** What drifts is drawn this many times as large, as its letters fall between the picture's pixels all the time. */
const DRIFT_DENSITY = 2;

const clamp = (u: number) => Math.max(0, Math.min(1, u));
/** Fast, then settling into place. */
const settle = (u: number) => 1 - (1 - u) ** 3;
const leave = (u: number) => u ** 3;
const smooth = (u: number) => u * u * (3 - 2 * u);

/** How a title or image has moved at `t`; undefined when it only stands there. */
export function overlayMotion(clip: TitleClip | ImageClip, t: number): SpriteMotion | undefined {
  const { moveIn, moveOut, drift } = clip;
  if (!moveIn && !moveOut && !drift) return undefined;
  const motion: SpriteMotion = { scale: 1, slide: 0, shift: [0, 0], shown: 1, wipe: { in: 1, inRight: false, out: 0, outRight: false }, density: 1 };
  const end = clip.t + clip.length;
  if (moveIn) {
    const u = clamp((t - clip.t) / Math.min(moveIn.length, clip.length));
    const right = moveIn.side === 'right';
    if (moveIn.type === 'slide') motion.slide += (right ? 1 : -1) * (1 - settle(u));
    else if (moveIn.type === 'rise') motion.shift[1] += RISE * (1 - settle(u));
    else if (moveIn.type === 'zoom') motion.scale *= 1 - ZOOM * (1 - settle(u));
    else if (moveIn.type === 'type') motion.shown = u;
    else { motion.wipe.in = smooth(u); motion.wipe.inRight = right; }
  }
  if (moveOut) {
    const seconds = Math.min(moveOut.length, clip.length);
    const u = clamp((t - (end - seconds)) / seconds);
    const right = moveOut.side !== 'left';
    if (moveOut.type === 'slide') motion.slide += (right ? 1 : -1) * leave(u);
    else if (moveOut.type === 'rise') motion.shift[1] -= RISE * leave(u);
    else if (moveOut.type === 'zoom') motion.scale *= 1 + ZOOM * leave(u);
    else if (moveOut.type === 'type') motion.shown = Math.min(motion.shown, 1 - u);
    // It is covered from the side it does not go to.
    else { motion.wipe.out = smooth(u); motion.wipe.outRight = !right; }
  }
  if (drift) {
    const amount = drift.amount ?? DRIFT_AMOUNT;
    const u = clamp((t - clip.t) / clip.length);
    motion.density = DRIFT_DENSITY;
    if (drift.type === 'zoomIn') motion.scale *= 1 + amount * u;
    else if (drift.type === 'zoomOut') motion.scale *= 1 + amount * (1 - u);
    else motion.shift[drift.type === 'left' || drift.type === 'right' ? 0 : 1] += (drift.type === 'left' || drift.type === 'up' ? -1 : 1) * amount * (u - 0.5);
  }
  return motion;
}

/** Problems with how a clip moves. */
export function checkMotion(c: Record<string, unknown>, where: string, errors: string[]): void {
  const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const moves = OVERLAY_MOVES.filter((move) => !move.words || c.type === 'title').map((move) => move.id);
  for (const field of ['moveIn', 'moveOut'] as const) {
    const move = c[field] as Partial<OverlayMove> | undefined;
    if (move === undefined) continue;
    if (!move || !moves.includes(move.type as OverlayMoveType)) { errors.push(`${where}.${field}.type must be one of ${moves.join(', ')}`); continue; }
    if (!isNum(move.length) || move.length <= 0) errors.push(`${where}.${field}.length must be > 0`);
    if (move.side !== undefined && move.side !== 'left' && move.side !== 'right') errors.push(`${where}.${field}.side must be left or right`);
  }
  const drift = c.drift as Partial<OverlayDrift> | undefined;
  if (drift === undefined) return;
  if (!drift || !DRIFTS.some(({ id }) => id === drift.type)) { errors.push(`${where}.drift.type must be one of ${DRIFTS.map(({ id }) => id).join(', ')}`); return; }
  if (drift.amount !== undefined && (!isNum(drift.amount) || drift.amount < 0 || drift.amount > MAX_DRIFT_AMOUNT)) errors.push(`${where}.drift.amount must be from 0 to ${MAX_DRIFT_AMOUNT}`);
}
