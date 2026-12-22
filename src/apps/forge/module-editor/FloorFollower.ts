/**
 * Floor rules for the module editor: where "the floor" under an object is,
 * and which objects count as standing on it.
 *
 * @file FloorFollower.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/**
 * How far above an object the downward ray starts, in metres. Enough to find
 * the floor of an object sunk slightly into it, or one moved up a ramp or a
 * step, without reaching the floor of the storey above.
 */
export const FLOOR_REACH_UP = 1;

/** Objects within this height of the floor (metres) count as standing on it. */
export const FLOOR_TOLERANCE = 0.15;

/** Height of the first floor hit by a ray cast straight down from (x, y, fromZ), or null. */
export type CastFloorDown = (x: number, y: number, fromZ: number) => number | null;

/** The floor under (x, y), searching down from a little above z. */
export function floorBelow(x: number, y: number, z: number, castDown: CastFloorDown): number | null {
  return castDown(x, y, z + FLOOR_REACH_UP);
}

/** Whether something at height z stands on a floor at height floor. */
export function isOnFloor(z: number, floor: number | null): boolean {
  return floor !== null && Math.abs(z - floor) <= FLOOR_TOLERANCE;
}

/**
 * Tracks objects that keep to the floor during one move. Each search starts
 * from the height the object last stood at, so it climbs a ramp step by step;
 * off the walkmesh it keeps that height.
 */
export class FloorFollower<T> {
  private heights = new Map<T, number>();

  constructor(private castDown: CastFloorDown) {}

  get size(): number {
    return this.heights.size;
  }

  clear(): void {
    this.heights.clear();
  }

  has(item: T): boolean {
    return this.heights.has(item);
  }

  /** Follows item from now on if it stands on the floor at (x, y, z). */
  addIfOnFloor(item: T, x: number, y: number, z: number): boolean {
    const floor = floorBelow(x, y, z, this.castDown);
    if(!isOnFloor(z, floor)){
      return false;
    }
    this.heights.set(item, floor as number);
    return true;
  }

  /** The height item should take at (x, y): the floor there, else the last floor it stood on. */
  heightAt(item: T, x: number, y: number): number | undefined {
    const last = this.heights.get(item);
    if(last === undefined){
      return undefined;
    }
    const floor = floorBelow(x, y, last, this.castDown);
    if(floor === null){
      return last;
    }
    this.heights.set(item, floor);
    return floor;
  }
}
