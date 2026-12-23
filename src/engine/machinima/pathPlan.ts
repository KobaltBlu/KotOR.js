import { Quaternion, Vector3 } from "@math";
import type { CameraKey, MachinimaTrack } from "@engine/machinima/MachinimaTrack";
import { evaluateCamera, isCut, keyAimPoint, type CameraPose, type TagResolver } from "@engine/machinima/trackEval";
import { shotRanges } from "@engine/machinima/trackShots";

/**
 * A camera track seen from above, for the studio's map: the path the camera
 * flies, where each key looks, and the walkable floor under it. World x/y
 * only; height is left out.
 *
 * @file pathPlan.ts
 */

/** One stretch of the path between two keys, as x, y pairs. */
export interface PlanSegment {
  /** From key index. */
  from: number;
  points: number[];
  /** The camera jumps instead of flying (a cut, or a Hold key). */
  jump: boolean;
}

export interface PlanBounds { minX: number; minY: number; maxX: number; maxY: number }

/** A camera seen from above: where it is, which way it faces (radians from +x), and its horizontal view angle. */
export interface PlanView { x: number; y: number; heading: number; fov: number }

/** Samples a second along a flying segment (enough for a smooth curve at map scale). */
const SAMPLES_PER_SECOND = 20;
const MAX_SAMPLES_PER_SEGMENT = 400;

/** The path the camera flies: one entry per pair of neighbouring keys in a shot, and one for each cut. */
export function samplePath(track: MachinimaTrack | null | undefined, resolve?: TagResolver): PlanSegment[] {
  const keys = track?.cameraKeys ?? [];
  const segments: PlanSegment[] = [];
  const pose: CameraPose = { position: new Vector3(), quaternion: new Quaternion(), fov: 55, segment: 0 };
  const at = (t: number): [number, number] => {
    evaluateCamera(track!, t, resolve, undefined, pose);
    return [pose.position.x, pose.position.y];
  };
  const shots = shotRanges(track);
  shots.forEach((shot, n) => {
    if (n > 0) {
      // Where the last shot ends (just before the cut), and where this one starts.
      segments.push({ from: shots[n - 1].last, points: [...at(shot.start - 1e-6), ...at(shot.start)], jump: true });
    }
    for (let i = shot.first; i < shot.last; i++) {
      const a = keys[i];
      const b = keys[i + 1];
      const from = Math.max(a.t, shot.start);
      const to = Math.min(b.t, shot.end);
      const jump = isCut(keys, i) || a.ease === 'hold';
      if (jump) {
        if (b.t <= shot.end && a.t >= shot.start) segments.push({ from: i, points: [a.pos[0], a.pos[1], b.pos[0], b.pos[1]], jump: true });
        continue;
      }
      // All of it trimmed off.
      if (to - from <= 1e-6) continue;
      const steps = Math.max(2, Math.min(MAX_SAMPLES_PER_SEGMENT, Math.ceil((to - from) * SAMPLES_PER_SECOND)));
      const points: number[] = [];
      for (let s = 0; s <= steps; s++) {
        // Just inside the end, so a cut there never picks the next shot.
        points.push(...at(s === 0 ? from : s === steps ? to - 1e-6 : from + ((to - from) * s) / steps));
      }
      if (to === b.t) {
        points[points.length - 2] = b.pos[0];
        points[points.length - 1] = b.pos[1];
      }
      segments.push({ from: i, points, jump: false });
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
export function keyHeading(key: CameraKey, resolve?: TagResolver): number | undefined {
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
  vertices?: Array<{ x: number; y: number }>;
}

/**
 * The walkable floor of an area's rooms as triangles (x, y per corner, six
 * numbers a triangle), for the map background.
 */
export function floorTriangles(rooms: ReadonlyArray<{ collisionManager?: { walkmesh?: WalkmeshLike } } | undefined> | undefined): Float32Array {
  const out: number[] = [];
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
      if (!a || !b || !c) continue;
      out.push(a.x, a.y, b.x, b.y, c.x, c.y);
    }
  }
  return Float32Array.from(out);
}

const turnAxis = new Vector3(0, 0, 1);
const turnQuat = new Quaternion();

/**
 * Turn a key to face `heading` from above (radians from +x), keeping its
 * tilt and roll. A fixed rotation turns about the vertical; an aim point
 * swings round the key at the same distance. A key aimed at a tag follows
 * the object, so it cannot be turned (returns false).
 */
export function turnKeyTo(key: CameraKey, heading: number): boolean {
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
