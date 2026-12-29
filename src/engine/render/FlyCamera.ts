import { Euler, Quaternion, Vector3 } from "@math";

/**
 * The free-fly (Navigate) camera's controls: a modern editor fly camera
 * rather than the original's rate-limited turn messages.
 *
 * - Look: mouse movement turns the view by a fixed angle per pixel, so a
 *   bigger move turns further (and as fast as the hand moves). The arrow
 *   keys pan and tilt at a steady, eased rate (Shift/Alt scale it too).
 * - Move: W/S fly along the view (pitch included), A/D strafe, E/Q rise and
 *   sink straight up and down; Shift is fast, Alt is slow, and the mouse
 *   wheel sets the base speed. Velocity eases toward the input so starts,
 *   stops and speed changes stay smooth on camera.
 *
 * Pitch is the camera's X rotation in 'YZX' order: 0 looks straight down,
 * PI/2 at the horizon, PI straight up.
 *
 * @file FlyCamera.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Mouse pixels that turn the view by the mouse sensitivity setting's degrees. */
export const FLY_LOOK_PX = 200;
/** Kept off straight down / straight up so yaw stays meaningful. */
export const FLY_PITCH_MARGIN = 0.01;
/** Base speed (world units per second) on entering the fly camera. */
export const FLY_DEFAULT_SPEED = 8;
export const FLY_MIN_SPEED = 0.5;
export const FLY_MAX_SPEED = 200;
/** Base speed factor per mouse-wheel notch. */
export const FLY_WHEEL_STEP = 1.2;
export const FLY_FAST = 4;
export const FLY_SLOW = 0.25;
/** How quickly velocity reaches the input (1/s); higher is snappier. */
export const FLY_RESPONSE = 10;
/** Arrow-key pan and tilt rates (rad/s) at normal speed. */
export const FLY_PAN_SPEED = 1.2;
export const FLY_TILT_SPEED = 0.9;

const _euler = new Euler(0, 0, 0, 'YZX');
const _quat = new Quaternion();
const _forward = new Vector3();
const _right = new Vector3();
const _target = new Vector3();

export function clampFlyPitch(pitch: number): number {
  return Math.min(Math.PI - FLY_PITCH_MARGIN, Math.max(FLY_PITCH_MARGIN, pitch));
}

/**
 * The yaw and pitch that look the way `quaternion` does (any roll is dropped).
 * Read from the view direction: an Euler decomposition only gives yaws within
 * a quarter turn of +y, and flips the pitch for the rest.
 */
export function flyAngles(quaternion: Quaternion): { yaw: number; pitch: number } {
  const forward = _forward.set(0, 0, -1).applyQuaternion(quaternion);
  const pitch = Math.acos(Math.max(-1, Math.min(1, -forward.z)));
  // Straight up or down the direction has no yaw; the camera's right side still does.
  if (Math.hypot(forward.x, forward.y) < 1e-4) {
    const right = _right.set(1, 0, 0).applyQuaternion(quaternion);
    return { yaw: Math.atan2(right.y, right.x), pitch: clampFlyPitch(pitch) };
  }
  return { yaw: Math.atan2(-forward.x, forward.y), pitch: clampFlyPitch(pitch) };
}

/** Yaw and pitch after the mouse moved (dx, dy) pixels; `sensitivityRad` is the turn per FLY_LOOK_PX. */
export function flyLook(yaw: number, pitch: number, dx: number, dy: number, sensitivityRad: number): { yaw: number; pitch: number } {
  const perPx = sensitivityRad / FLY_LOOK_PX;
  return { yaw: yaw - dx * perPx, pitch: clampFlyPitch(pitch - dy * perPx) };
}

/** The base speed after `notches` wheel steps (positive is faster). */
export function flySpeedAfterWheel(speed: number, notches: number): number {
  return Math.min(FLY_MAX_SPEED, Math.max(FLY_MIN_SPEED, speed * Math.pow(FLY_WHEEL_STEP, notches)));
}

export interface FlyInput {
  /** -1..1 along the view. */
  forward: number;
  /** -1..1 to the right. */
  strafe: number;
  /** -1..1 straight up. */
  raise: number;
  fast: boolean;
  slow: boolean;
}

/** The world velocity the input asks for at this yaw/pitch and base speed. */
export function flyTargetVelocity(yaw: number, pitch: number, input: FlyInput, speed: number, out = new Vector3()): Vector3 {
  _euler.set(pitch, 0, yaw, 'YZX');
  _quat.setFromEuler(_euler);
  _forward.set(0, 0, -1).applyQuaternion(_quat);
  _right.set(1, 0, 0).applyQuaternion(_quat);
  out.set(0, 0, 0)
    .addScaledVector(_forward, input.forward)
    .addScaledVector(_right, input.strafe);
  out.z += input.raise;
  // Diagonals are no faster than straight moves.
  if (out.lengthSq() > 1) out.normalize();
  const scale = speed * (input.fast ? FLY_FAST : 1) * (input.slow ? FLY_SLOW : 1);
  return out.multiplyScalar(scale);
}

/** Ease `velocity` toward the input's target over `delta` seconds (in place). */
export function flyStep(velocity: Vector3, yaw: number, pitch: number, input: FlyInput, speed: number, delta: number): Vector3 {
  flyTargetVelocity(yaw, pitch, input, speed, _target);
  const t = 1 - Math.exp(-FLY_RESPONSE * Math.max(0, delta));
  return velocity.lerp(_target, t);
}

/** Ease a rate toward `target` over `delta` seconds, as velocity eases. */
export function flyEase(current: number, target: number, delta: number): number {
  return current + (target - current) * (1 - Math.exp(-FLY_RESPONSE * Math.max(0, delta)));
}

/** Pan/tilt rate factor for the speed modifiers (gentler than movement's). */
export function flyTurnScale(fast: boolean, slow: boolean): number {
  return (fast ? 2 : 1) * (slow ? FLY_SLOW : 1);
}
