/**
 * A GIT camera's Orientation is its heading: a turn about the up (Z) axis,
 * stored as a quaternion (the shipped areas set only z and w). Its tilt is
 * the separate Pitch field and is not baked into Orientation.
 *
 * Yaw is read the way the game reads it, from where the orientation turns
 * the +Y axis, so any quaternion a module holds gives the game's heading.
 *
 * @file cameraOrientation.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { Quaternion } from "@math";

export interface CameraOrientationLike {
  x: number;
  y: number;
  z: number;
  w: number;
}

/** Camera Orientation → heading in radians (0 looks along +Y, positive turns toward −X). */
export function yawFromCameraOrientation(orientation: CameraOrientationLike): number {
  const { x, y, z, w } = orientation;
  // Where the orientation sends +Y.
  const fx = 2 * (y * x - z * w);
  const fy = 1 - 2 * (x * x + z * z);
  if(Math.abs(fx) < 1e-9 && Math.abs(fy) < 1e-9) return 0;
  return Math.atan2(-fx, fy);
}

/** Heading in radians → camera Orientation (a turn about Z). */
export function cameraOrientationFromYaw(yaw: number): Quaternion {
  const half = yaw / 2;
  return new Quaternion(0, 0, Math.sin(half), Math.cos(half));
}

/** Write a heading into an existing quaternion. */
export function setCameraOrientationFromYaw(
  target: Quaternion,
  yaw: number,
): Quaternion {
  return target.copy(cameraOrientationFromYaw(yaw));
}
