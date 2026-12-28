/**
 * Facing helpers shared by creatures, actions and scripts.
 *
 * Model yaw θ (rotation.z) points the creature along (−sin θ, cos θ).
 * Scripts speak in degrees counter-clockwise from due east, so 0° = east,
 * 90° = north.
 */

const TWO_PI = Math.PI * 2;
const RAD_TO_DEG = 180 / Math.PI;
const DEG_TO_RAD = Math.PI / 180;

/** Peak creature turn rate in radians per second (K1 and TSL). */
export const CREATURE_TURN_RATE = 4.0;
/** Slowest share of the peak rate, used for the last few degrees of a turn. */
export const CREATURE_TURN_MIN_SCALE = 0.55;

/** Wrap an angle into [−π, π). */
export function wrapRadians(angle: number): number {
  return angle - TWO_PI * Math.floor((angle + Math.PI) / TWO_PI);
}

/** Model yaw that faces from (fromX, fromY) toward (toX, toY). */
export function yawToward(fromX: number, fromY: number, toX: number, toY: number): number {
  return Math.atan2(toY - fromY, toX - fromX) - Math.PI / 2;
}

/** The direction a model yaw points in, as saves store it. */
export function directionFromYaw(yaw: number): { x: number; y: number } {
  return { x: -Math.sin(yaw), y: Math.cos(yaw) };
}

/** Script degrees (counter-clockwise from east) → model yaw. */
export function yawFromDegrees(degrees: number): number {
  return wrapRadians(degrees * DEG_TO_RAD - Math.PI / 2);
}

/** Model yaw → script degrees in [0, 360). */
export function degreesFromYaw(yaw: number): number {
  const degrees = (yaw + Math.PI / 2) * RAD_TO_DEG;
  const wrapped = degrees - 360 * Math.floor(degrees / 360);
  return wrapped >= 360 ? 0 : wrapped;
}

/** Creatures step round with their feet only when they have further than this to turn. */
export const TURN_CLIP_MIN_ANGLE = 15 * Math.PI / 180;

/** 1 to step round to the left (counter-clockwise), -1 to the right, 0 to pivot without a step. */
export function turnStepDirection(remaining: number): number {
  return Math.abs(remaining) > TURN_CLIP_MIN_ANGLE ? Math.sign(remaining) : 0;
}

/**
 * How far a creature turns this frame toward a facing `remaining` radians
 * away. Large turns run at the full rate; the last stretch eases down to
 * 55% of it, so creatures settle into a facing instead of stopping dead.
 */
export function creatureTurnStep(remaining: number, delta: number): number {
  const scale = Math.min(1, Math.max(CREATURE_TURN_MIN_SCALE, (1 - Math.cos(remaining)) * 3));
  return CREATURE_TURN_RATE * scale * delta;
}

/** Conversation partners look at each other with their heads up to this far apart (m). */
export const DIALOG_LOOK_RANGE = 10;

/**
 * Body yaw for a creature whose head turns up to `headArc` radians toward
 * someone it talks to: unchanged while the head can reach, otherwise turned
 * just far enough to bring them a degree inside its reach.
 */
export function yawWithinHeadReach(yaw: number, towardYaw: number, headArc: number): number {
  const offset = wrapRadians(towardYaw - yaw);
  if(Math.abs(offset) <= headArc) return yaw;
  return wrapRadians(yaw + Math.sign(offset) * (Math.abs(offset) - headArc - DEG_TO_RAD));
}
