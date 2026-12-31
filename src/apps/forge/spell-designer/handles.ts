import { Matrix4, Quaternion, Vector3, type CameraLike } from "@math";
import type * as KotOR from "@apps/forge/KotOR";

/** Where a point is in a view `width` by `height`, or nothing when it is behind the camera. */
export function toScreen(point: Vector3, camera: CameraLike, width: number, height: number): { x: number; y: number } | undefined {
  const { x, y, z } = point.clone().project(camera);
  return z > 1 ? undefined : { x: (x + 1) / 2 * width, y: (1 - y) / 2 * height };
}

const eyeOf = ({ matrixWorld: { elements } }: CameraLike): Vector3 => new Vector3(elements[12], elements[13], elements[14]);
const aheadOf = ({ matrixWorld: { elements } }: CameraLike): Vector3 => new Vector3(-elements[8], -elements[9], -elements[10]).normalize();

/** The point under the pointer that is as far away as `beside`. */
export function fromScreen(at: { x: number; y: number }, beside: Vector3, camera: CameraLike, width: number, height: number): Vector3 {
  const eye = eyeOf(camera);
  const ahead = aheadOf(camera);
  const ray = new Vector3(at.x / width * 2 - 1, 1 - at.y / height * 2, 0.5).unproject(camera).sub(eye);
  return eye.clone().addScaledVector(ray, beside.clone().sub(eye).dot(ahead) / ray.dot(ahead));
}

/** Where what a part hangs on is while nothing moves, given where the model's root is. */
export function restingParent(node: KotOR.OdysseyModelNode, root: Matrix4): Matrix4 {
  const above: KotOR.OdysseyModelNode[] = [];
  for (let each = node.parent; each?.parent; each = each.parent) above.unshift(each);
  const place = root.clone();
  for (const { position, quaternion } of above) place.multiply(new Matrix4().compose(position, quaternion, new Vector3(1, 1, 1)));
  return place;
}

const turnOf = (place: Matrix4): Quaternion => {
  const turn = new Quaternion();
  place.decompose(new Vector3(), turn, new Vector3());
  return turn;
};

/** The way a part's particles go when they don't spread. */
export const directionOf = (parent: Matrix4, turn: Quaternion): Vector3 => new Vector3(0, 0, 1).applyQuaternion(turn).applyQuaternion(turnOf(parent)).normalize();

/** Turn a part the short way, so that its particles go in `direction`. */
export function aimed(parent: Matrix4, turn: Quaternion, direction: Vector3): Quaternion {
  const above = turnOf(parent);
  const by = new Quaternion().setFromUnitVectors(directionOf(parent, turn), direction.clone().normalize());
  return above.clone().invert().multiply(by).multiply(above).multiply(turn).normalize();
}

/** Points at one distance from a part, from one side of where it points to the other, as seen from the camera. */
export function fan(origin: Vector3, direction: Vector3, far: number, camera: CameraLike, angles: readonly number[]): Vector3[] {
  const ahead = aheadOf(camera);
  const side = new Vector3().crossVectors(direction, ahead);
  // It points right at the camera, or right away.
  if (side.lengthSq() < 1e-6) side.set(camera.matrixWorld.elements[0], camera.matrixWorld.elements[1], camera.matrixWorld.elements[2]);
  side.normalize();
  return angles.map((angle) => origin.clone().addScaledVector(direction, Math.cos(angle) * far).addScaledVector(side, Math.sin(angle) * far));
}

const HALF_TURN = Array.from({ length: 181 }, (_, i) => i * Math.PI / 180);

/** How wide it sprays, all of it, when its edge is dragged to the pointer. */
export function spreadAt(at: { x: number; y: number }, origin: Vector3, direction: Vector3, far: number, camera: CameraLike, width: number, height: number): number {
  let nearest = 0;
  let least = Infinity;
  fan(origin, direction, far, camera, HALF_TURN).forEach((point, i) => {
    const seen = toScreen(point, camera, width, height);
    const away = seen ? Math.hypot(seen.x - at.x, seen.y - at.y) : Infinity;
    if (away < least) [nearest, least] = [HALF_TURN[i], away];
  });
  return nearest * 2;
}
