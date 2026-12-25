import type { IOdysseyControllerFrameGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerFrameGeneric";

type Point = { x: number; y: number; z: number };

function cubic(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const s = 1 - t;
  return s * s * s * p0 + 3 * s * s * t * p1 + 3 * s * t * t * p2 + t * t * t * p3;
}

/**
 * The point a fraction `t` of the way from one key to the next.
 *
 * A curved key holds its value (`x`, `y`, `z`) and two handles relative to
 * it: `b` shapes the curve arriving at the key and `c` the curve leaving it.
 * Two neighbouring keys make one cubic curve, which passes through both
 * values. Plain keys join with a straight line.
 */
export function sampleKeyPair<T extends Point>(
  last: IOdysseyControllerFrameGeneric,
  next: IOdysseyControllerFrameGeneric,
  t: number,
  out: T
): T {
  if((last.isBezier || next.isBezier) && last !== next){
    const leave = last.c, arrive = next.b;
    out.x = cubic(last.x, last.x + (leave?.x || 0), next.x + (arrive?.x || 0), next.x, t);
    out.y = cubic(last.y, last.y + (leave?.y || 0), next.y + (arrive?.y || 0), next.y, t);
    out.z = cubic(last.z, last.z + (leave?.z || 0), next.z + (arrive?.z || 0), next.z, t);
    return out;
  }
  out.x = last.x + (next.x - last.x) * t;
  out.y = last.y + (next.y - last.y) * t;
  out.z = last.z + (next.z - last.z) * t;
  return out;
}
