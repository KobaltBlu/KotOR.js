/**
 * How far back from the module entry the editor camera can sit and still be
 * over the same floor: steps back along -facing while there is walkable floor
 * beneath, near the entry's height. Keeps the opening view inside the room or
 * corridor instead of behind a wall.
 *
 * `floorAt` returns the floor height under (x, y), or null where there is none.
 * Returns `maxDistance` when the entry itself has no floor under it (no
 * walkmesh to go by).
 */
export function entryCameraDistance(
  entry: { x: number; y: number; z: number },
  facing: { x: number; y: number },
  maxDistance: number,
  floorAt: (x: number, y: number) => number | null,
  step = 0.5,
  maxRise = 1.5,
): number {
  const onFloor = (d: number) => {
    const z = floorAt(entry.x - facing.x * d, entry.y - facing.y * d);
    return z !== null && Math.abs(z - entry.z) <= maxRise;
  };
  if(!onFloor(0)) return maxDistance;
  let distance = 0;
  for(let d = step; d <= maxDistance + 1e-6; d += step){
    if(!onFloor(d)) break;
    distance = d;
  }
  return distance;
}
