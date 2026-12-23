import { Quaternion, Vector3 } from "@math";
import type { CameraKey, MachinimaSequence } from "@engine/machinima/MachinimaSequence";
import { evaluateCamera, isCut, keyAimPoint, newPose, type TagResolver } from "@engine/machinima/cameraEval";
import { isGameShot, shotRanges } from "@engine/machinima/sequenceShots";

/**
 * The camera's path seen from above, for the studio's map: the path the camera
 * flies, where each key looks, and the walkable floor under it, in world x/y.
 * Heights go on a scale of their own beside it.
 *
 * @file pathPlan.ts
 */

/** One stretch of the path between two keys, as x, y pairs. */
export interface PlanSegment {
  points: number[];
  /** The camera jumps instead of flying (a cut, or a Hold key). */
  jump: boolean;
}

export interface PlanBounds { minX: number; minY: number; maxX: number; maxY: number }

/** A camera seen from above: where it is, which way it faces (radians from +x), and its horizontal view angle. */
export interface PlanView { x: number; y: number; z: number; heading: number; fov: number }

/** Samples a second along a flying segment (enough for a smooth curve at map scale). */
const SAMPLES_PER_SECOND = 20;
const MAX_SAMPLES_PER_SEGMENT = 400;

/**
 * The path the camera flies: one entry per pair of neighbouring keys in a
 * shot, and one for each cut. Shots filmed by the game's camera have none.
 */
export function samplePath(sequence: MachinimaSequence | null | undefined, resolve?: TagResolver): PlanSegment[] {
  if (!sequence) return [];
  const segments: PlanSegment[] = [];
  const pose = newPose();
  const at = (t: number): [number, number] => {
    evaluateCamera(sequence, t, resolve, pose);
    return [pose.position.x, pose.position.y];
  };
  const shots = shotRanges(sequence).filter(({ shot }) => !isGameShot(shot) && shot.keys.length);
  shots.forEach(({ shot, start, end, index }, n) => {
    // Where the last shot ends (just before the cut), and where this one starts.
    if (n > 0 && shots[n - 1].index === index - 1) segments.push({ points: [...at(start - 1e-6), ...at(start)], jump: true });
    for (let i = 0; i < shot.keys.length - 1; i++) {
      const a = shot.keys[i];
      const b = shot.keys[i + 1];
      const from = Math.max(a.t, 0);
      const to = Math.min(b.t, shot.length);
      if (isCut(shot.keys, i) || a.ease === 'hold') {
        if (b.t <= shot.length && a.t >= 0) segments.push({ points: [a.pos[0], a.pos[1], b.pos[0], b.pos[1]], jump: true });
        continue;
      }
      // All of it trimmed off.
      if (to - from <= 1e-6) continue;
      const steps = Math.max(2, Math.min(MAX_SAMPLES_PER_SEGMENT, Math.ceil((to - from) * SAMPLES_PER_SECOND)));
      const points: number[] = [];
      for (let s = 0; s <= steps; s++) {
        // Just inside the end, so a cut there never picks the next shot.
        points.push(...at(Math.min(end - 1e-6, start + from + ((to - from) * s) / steps)));
      }
      if (to === b.t) {
        points[points.length - 2] = b.pos[0];
        points[points.length - 1] = b.pos[1];
      }
      segments.push({ points, jump: false });
    }
  });
  return segments;
}

const forward = new Vector3();
const scratchQuat = new Quaternion();
const scratchAim = new Vector3();

/** The heading (radians from +x, toward +y) of a camera with this rotation; the camera looks down its -z. */
export function headingOf(quaternion: Quaternion): number {
  forward.set(0, 0, -1).applyQuaternion(quaternion);
  return Math.atan2(forward.y, forward.x);
}

/** Which way a key looks from above, or undefined when its aim cannot be found (a missing tag). */
export function keyHeading(key: Pick<CameraKey, 'pos' | 'look'>, resolve?: TagResolver): number | undefined {
  const look = key.look as Record<string, unknown>;
  if ('quat' in look) {
    const q = look.quat as number[];
    return headingOf(scratchQuat.set(q[0], q[1], q[2], q[3]).normalize());
  }
  const aim = keyAimPoint(key, resolve, scratchAim);
  if (!aim) return undefined;
  const dx = aim.x - key.pos[0];
  const dy = aim.y - key.pos[1];
  if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) return undefined;
  return Math.atan2(dy, dx);
}

/** Horizontal view angle (radians) for a vertical field of view and screen aspect. */
export function horizontalFov(verticalDeg: number, aspect: number): number {
  const v = (verticalDeg * Math.PI) / 180;
  return 2 * Math.atan(Math.tan(v / 2) * Math.max(0.1, aspect));
}

/** Bounds of a list of x, y pairs, grown into `into` when given. */
export function boundsOf(points: ArrayLike<number>, into?: PlanBounds): PlanBounds | undefined {
  let b = into;
  for (let i = 0; i + 1 < points.length; i += 2) {
    const x = points[i];
    const y = points[i + 1];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (!b) b = { minX: x, minY: y, maxX: x, maxY: y };
    else {
      if (x < b.minX) b.minX = x;
      if (y < b.minY) b.minY = y;
      if (x > b.maxX) b.maxX = x;
      if (y > b.maxY) b.maxY = y;
    }
  }
  return b;
}

interface WalkmeshLike {
  faces?: Array<{ a: number; b: number; c: number; walk?: boolean; surfacemat?: { walk?: boolean } }>;
  vertices?: Array<{ x: number; y: number; z?: number }>;
}

type RoomsLike = ReadonlyArray<{ collisionManager?: { walkmesh?: WalkmeshLike } } | undefined> | undefined;

/** Every walkable triangle of the rooms' walkmeshes. */
function* walkableFaces(rooms: RoomsLike) {
  for (const room of rooms ?? []) {
    const wok = room?.collisionManager?.walkmesh;
    const vertices = wok?.vertices;
    if (!wok?.faces?.length || !vertices) continue;
    for (const face of wok.faces) {
      // Walkable is the face's surface material (surfacemat.2da); the face flag is a fallback.
      if (!(face?.surfacemat ? face.surfacemat.walk : face?.walk)) continue;
      const a = vertices[face.a];
      const b = vertices[face.b];
      const c = vertices[face.c];
      if (a && b && c) yield [a, b, c] as const;
    }
  }
}

/**
 * The walkable floor of an area's rooms as triangles (x, y per corner, six
 * numbers a triangle), for the map background.
 */
export function floorTriangles(rooms: RoomsLike): Float32Array {
  const out: number[] = [];
  for (const [a, b, c] of walkableFaces(rooms)) out.push(a.x, a.y, b.x, b.y, c.x, c.y);
  return Float32Array.from(out);
}

/**
 * The height of the walkable floor under a point: the highest one below it, as
 * areas can have floors above one another. Undefined where there is none.
 */
export function floorUnder(rooms: RoomsLike, x: number, y: number, z: number): number | undefined {
  let found: number | undefined;
  for (const [a, b, c] of walkableFaces(rooms)) {
    const area = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    if (Math.abs(area) < 1e-9) continue;
    const u = ((b.y - c.y) * (x - c.x) + (c.x - b.x) * (y - c.y)) / area;
    const v = ((c.y - a.y) * (x - c.x) + (a.x - c.x) * (y - c.y)) / area;
    const w = 1 - u - v;
    if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
    const height = u * (a.z ?? 0) + v * (b.z ?? 0) + w * (c.z ?? 0);
    if (height <= z + 1e-3 && (found === undefined || height > found)) found = height;
  }
  return found;
}

/** The heights a scale covers and how far apart its marks are, in metres. */
export interface HeightRange { min: number; max: number; step: number }

const HEIGHT_STEPS = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];

/** A scale that fits these heights with room to move past them, at least `least` metres of it. */
export function heightRange(heights: readonly number[], least = 5): HeightRange {
  const known = heights.filter(Number.isFinite);
  const low = known.length ? Math.min(...known) : 0;
  const high = known.length ? Math.max(...known) : 0;
  const span = Math.max(least, (high - low) * 1.3);
  const middle = (low + high) / 2;
  return { min: middle - span / 2, max: middle + span / 2, step: HEIGHT_STEPS.find((s) => span / s <= 8) ?? 1000 };
}

const turnAxis = new Vector3(0, 0, 1);
const turnQuat = new Quaternion();

/**
 * Turn a key to face `heading` from above (radians from +x), keeping its
 * tilt and roll. A fixed rotation turns about the vertical; an aim point
 * swings round the key at the same distance. A key aimed at a tag follows
 * the object, so it cannot be turned (returns false).
 */
export function turnKeyTo(key: Pick<CameraKey, 'pos' | 'look'>, heading: number): boolean {
  const current = keyHeading(key);
  if (current === undefined) return false;
  const delta = heading - current;
  const look = key.look as Record<string, unknown>;
  if ('quat' in look) {
    const q = look.quat as number[];
    turnQuat.setFromAxisAngle(turnAxis, delta).multiply(scratchQuat.set(q[0], q[1], q[2], q[3]).normalize());
    look.quat = [round5(turnQuat.x), round5(turnQuat.y), round5(turnQuat.z), round5(turnQuat.w)];
    return true;
  }
  if ('point' in look) {
    const p = look.point as number[];
    const dx = p[0] - key.pos[0];
    const dy = p[1] - key.pos[1];
    const cos = Math.cos(delta);
    const sin = Math.sin(delta);
    look.point = [round3(key.pos[0] + dx * cos - dy * sin), round3(key.pos[1] + dx * sin + dy * cos), p[2]];
    return true;
  }
  return false;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const round5 = (n: number) => Math.round(n * 100000) / 100000;
