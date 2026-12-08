import { Matrix4, type Vector3Like } from "@math";

const lift = new Matrix4().makeTranslation(0, 0, 0.001);
const offset = new Matrix4();

/**
 * Where a room's walkmesh sits in the world. Room .wok vertices are in area
 * space, already where the room stood when they loaded (`origin`), so the
 * walkmesh only follows the room's moves since: its frame's world matrix
 * less that origin, lifted a hair off the floor so it doesn't z-fight it.
 */
export function roomWalkmeshMatrix(frameWorld: Matrix4, origin: Vector3Like, out: Matrix4): Matrix4 {
  offset.makeTranslation(-origin.x, -origin.y, -origin.z).premultiply(frameWorld);
  return out.multiplyMatrices(offset, lift);
}
