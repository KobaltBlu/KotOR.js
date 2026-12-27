import { Quaternion, Vector3 } from "@math";

const _direction = new Vector3();
const _xAxis = new Vector3(1, 0, 0);
const _zAxis = new Vector3(0, 0, 1);
const _yaw = new Quaternion();
const _pitch = new Quaternion();

/** Turn a projectile's model, built along +Y, down its flight without rolling it. */
export function faceAlongFlight(model: { quaternion: Quaternion }, from: Vector3, to: Vector3): void {
  _direction.copy(to).sub(from);
  if(_direction.lengthSq() <= 0.0001) return;
  const { x, y, z } = _direction;
  _yaw.setFromAxisAngle(_zAxis, Math.atan2(-x, y));
  _pitch.setFromAxisAngle(_xAxis, Math.atan2(z, Math.hypot(x, y)));
  model.quaternion.multiplyQuaternions(_yaw, _pitch);
}
