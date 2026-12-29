import { MathUtils, Quaternion, Vector3 } from "@math";

/** Turn, in degrees, from a gun mount's facing (+Y) to a target. */
export interface GunAim {
  yaw: number;
  pitch: number;
  /** Straight-line distance to the target. */
  distance: number;
}

const _toTarget = new Vector3();
const _offset = new Vector3();
const _mountInverse = new Quaternion();
const _pitchRotation = new Quaternion();
const _xAxis = new Vector3(1, 0, 0);
const _zAxis = new Vector3(0, 0, 1);

/**
 * Where a target lies as seen from a gun mount. The mount is the part the gun
 * hangs on, not the gun itself, which has already been turned to the target.
 * A target's offset counts from the gun, so the gun looks that far to the other
 * side of the target; it turns the opposite way to the mount.
 */
export function gunAimAt(
  gunPosition: Vector3, mountRotation: Quaternion | undefined, target: Vector3, offset?: Vector3
): GunAim {
  _toTarget.copy(target).sub(gunPosition);
  if(mountRotation) _mountInverse.copy(mountRotation).invert();
  else _mountInverse.identity();
  if(offset) _toTarget.sub(_offset.copy(offset).applyQuaternion(_mountInverse));
  _toTarget.applyQuaternion(_mountInverse);
  const flat = Math.hypot(_toTarget.x, _toTarget.y);
  return {
    yaw: flat === 0 ? 0 : MathUtils.radToDeg(Math.atan2(-_toTarget.x, _toTarget.y)),
    pitch: MathUtils.radToDeg(Math.atan2(_toTarget.z, flat)),
    distance: _toTarget.length(),
  };
}

/** A gun fires only when the target is inside both of its limits (a limit of 0 means dead ahead). */
export function isWithinSpread(aim: GunAim, horizontal: number, vertical: number): boolean {
  return Math.abs(aim.yaw) <= horizontal && Math.abs(aim.pitch) <= vertical;
}

/** The gun's turn on its mount: straight at the target, stopped at the gun's limits. */
export function gunTurn(aim: GunAim, horizontal: number, vertical: number, out: Quaternion): Quaternion {
  const h = Math.max(0, horizontal), v = Math.max(0, vertical);
  const yaw = MathUtils.clamp(aim.yaw, -h, h);
  const pitch = MathUtils.clamp(aim.pitch, -v, v);
  out.setFromAxisAngle(_zAxis, MathUtils.degToRad(yaw));
  return out.multiply(_pitchRotation.setFromAxisAngle(_xAxis, MathUtils.degToRad(pitch)));
}
