/**
 * Orientation keys packed into one word: x and y in 11 bits, z in 10, and w
 * implied positive.
 *
 * @file packedQuaternion.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

const QUAT_X_MASK = 0x07ff;
const QUAT_Y_MASK = 0x07ff;
const QUAT_Z_MASK = 0x03ff;
const QUAT_Y_SHIFT = 11;
const QUAT_Z_SHIFT = 22;

/** A packed orientation key: x and y in 11 bits, z in 10, w implied. */
export function unpackQuaternion(packed: number): [number, number, number, number] {
  const p = packed >>> 0;
  const x = (p & QUAT_X_MASK) / 1023 - 1;
  const y = ((p >>> QUAT_Y_SHIFT) & QUAT_Y_MASK) / 1023 - 1;
  const z = ((p >>> QUAT_Z_SHIFT) & QUAT_Z_MASK) / 511 - 1;
  const squares = x * x + y * y + z * z;
  if(squares <= 1) return [x, y, z, Math.sqrt(1 - squares)];
  const length = Math.sqrt(squares);
  return [x / length, y / length, z / length, 0];
}

export function packQuaternion([x, y, z, w]: [number, number, number, number]): number {
  // w is implied positive: flip the sign of the whole when it isn't.
  if(w < 0){ x = -x; y = -y; z = -z; w = -w; }
  const clamp = (v: number, max: number) => Math.max(0, Math.min(max, v));
  const bx = Math.round((x + 1) * 1023), by = Math.round((y + 1) * 1023), bz = Math.round((z + 1) * 511);
  // Nearest rounding can land just inside or outside the unit sphere and so
  // change the implied w; take the neighbouring code that unpacks closest.
  let best = 0, bestError = Infinity;
  for(let dz = 0; dz <= 2; dz++){
    for(let dy = 0; dy <= 2; dy++){
      for(let dx = 0; dx <= 2; dx++){
        const px = clamp(bx + (dx === 2 ? -1 : dx), QUAT_X_MASK);
        const py = clamp(by + (dy === 2 ? -1 : dy), QUAT_Y_MASK);
        const pz = clamp(bz + (dz === 2 ? -1 : dz), QUAT_Z_MASK);
        const packed = (px | (py << QUAT_Y_SHIFT) | (pz << QUAT_Z_SHIFT)) >>> 0;
        const [ux, uy, uz, uw] = unpackQuaternion(packed);
        const error = (ux - x) ** 2 + (uy - y) ** 2 + (uz - z) ** 2 + (uw - w) ** 2;
        if(error < bestError){ best = packed; bestError = error; }
      }
    }
  }
  return best;
}
