import { Vector3 } from "@math";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { getCreaturePersonalSpace, getPathPersonalSpace } from "@engine/combat/attackRange";
import { isCreatureCapsuleClear } from "@engine/pathfinding/creatureCapsuleClear";
import { hasClearWalkLine, hasWalkLineClear } from "@engine/pathfinding/walkLineClear";
import { DENSIFY_MIN_FINE, smoothSelection } from "@engine/pathfinding/smoothNodeSelection";

/**
 * Finds a way on a grid of cells one personal space wide, for areas without
 * path points and for ends the path points can't reach.
 *
 * The grid is centred on the destination, with one axis pointing back at the
 * walker. The search goes from the walker to the destination, always trying
 * the neighbour closest to the destination first, on a step budget that grows
 * until a way is found.
 *
 * @file gridPath.ts
 */

/** The step budget grows from the straight distance + 4 to the straight distance + 36. */
const MAX_EXTRA_STEPS = 36;
/** One pass gives up after looking at this many cells. */
const MAX_CELLS_PER_PASS = 64;
/** Cells remembered between visits. */
const VISITED_SLOTS = 256;

const _beside = new Vector3();

type Successor = { cost: number; side: number; along: number };

/** Cells to either side of the destination a key has room for. */
const KEY_REACH = 4096;
const CELL_KEYS = (2 * KEY_REACH) ** 2;
const cellKey = (side: number, along: number): number => (side + KEY_REACH) * 2 * KEY_REACH + along + KEY_REACH;

const manhattan = (side: number, along: number): number => Math.abs(side) + Math.abs(along);

/** What earlier visits spent and had left. A newer cell takes over the slot of an older one. */
class VisitedCells {
  private readonly slots = new Array<{ side: number; along: number; spent: number; remaining: number } | undefined>(VISITED_SLOTS);

  private slot(side: number, along: number): number {
    return (((side * 17 + along * 23 + 6000) % VISITED_SLOTS) + VISITED_SLOTS) % VISITED_SLOTS;
  }

  /** True when an earlier visit got here more cheaply or with as much budget left. */
  makesPointless(side: number, along: number, spent: number, remaining: number): boolean {
    const seen = this.slots[this.slot(side, along)];
    if(!seen || seen.side !== side || seen.along !== along) return false;
    return seen.spent < spent || remaining <= seen.remaining;
  }

  put(side: number, along: number, spent: number, remaining: number){
    this.slots[this.slot(side, along)] = { side, along, spent, remaining };
  }
}

/**
 * How many cells short of the destination a grid path may end: the move's
 * arrival distance in whole personal spaces.
 */
export function getGridStepTolerance(range: number, personalSpace: number): number {
  return Math.trunc(personalSpace !== 0 ? range / personalSpace : range);
}

/**
 * Somebody stands so close to the destination that no step onto it can be
 * clear. Only a walker who already starts inside that person's space gets
 * through it, so then the search has to find out.
 */
function isDestinationTaken(area: Area, origin: Vector3, dest: Vector3, creatureSpace: number, tolerance: number, owner?: GameObject): boolean {
  if(tolerance >= 1) return false;
  const beside = _beside.set(dest.x + 1e-4, dest.y, dest.z);
  const { clear, blockingCreatureId } = isCreatureCapsuleClear(area, beside, dest, { owner, crePersonalSpace: creatureSpace, softClearStartOverlap: false });
  if(clear) return false;
  const blocker = area.creatures?.find((creature) => creature.id === blockingCreatureId);
  if(!blocker?.position) return false;
  const reach = creatureSpace + getCreaturePersonalSpace(blocker) + 0.01;
  return Math.hypot(blocker.position.x - dest.x, blocker.position.y - dest.y) < reach - 0.01
    && Math.hypot(blocker.position.x - origin.x, blocker.position.y - origin.y) > reach + 0.01;
}

/**
 * World points from origin to dest, or to a cell within the arrival distance
 * of it. Undefined if there is no way.
 */
export function buildGridPath(
  area: Area | undefined,
  origin: Vector3,
  dest: Vector3,
  options: {
    owner?: GameObject;
    personalSpace?: number;
    checkCreatures?: boolean;
    /** Arrival distance of the move. */
    range?: number;
  } = {}
): Vector3[] | undefined {
  if(!area) return undefined;

  const dist = Math.hypot(dest.x - origin.x, dest.y - origin.y);
  if(dist < 0.05 || hasClearWalkLine(area, origin, dest, options.owner)){
    return [origin.clone(), dest.clone()];
  }

  const personalSpace = options.personalSpace
    ?? (options.owner ? getPathPersonalSpace(options.owner as Creature) : 0.5);
  const creatureSpace = options.owner ? getCreaturePersonalSpace(options.owner as Creature) : personalSpace;
  const checkCreatures = options.checkCreatures !== false;
  const tolerance = getGridStepTolerance(options.range ?? 0, personalSpace);
  const cell = Math.max(0.1, personalSpace);
  const alongX = (origin.x - dest.x) / dist * cell;
  const alongY = (origin.y - dest.y) / dist * cell;
  const startAlong = Math.trunc(dist / cell + 0.5);
  const startsOnCell = Math.abs(dist - startAlong * cell) < 1e-6;

  /** The walker starts from its own position, not from the cell it stands in. */
  const position = (side: number, along: number, isStart: boolean, out: Vector3): Vector3 => isStart
    ? out.copy(origin)
    : out.set(
      dest.x + alongY * side + alongX * along,
      dest.y - alongX * side + alongY * along,
      dest.z + (origin.z - dest.z) * Math.min(1, Math.max(0, along / startAlong))
    );

  // Every pass asks about the same steps, so each is tested once per plot.
  const tested = new Map<number, boolean>();
  const testedFromOrigin = new Map<number, boolean>();
  const creatureSpaces = new Map<Creature, number>();
  const from = new Vector3();
  const to = new Vector3();
  const isClear = (side: number, along: number, isStart: boolean, toSide: number, toAlong: number): boolean => {
    const known = isStart ? testedFromOrigin : tested;
    const key = cellKey(side, along) * CELL_KEYS + cellKey(toSide, toAlong);
    let clear = known.get(key);
    if(clear === undefined){
      position(side, along, isStart, from);
      position(toSide, toAlong, false, to);
      const isStep = Math.abs(toSide - side) <= 1 && Math.abs(toAlong - along) <= 1;
      clear = (!checkCreatures || isCreatureCapsuleClear(area, from, to, { owner: options.owner, crePersonalSpace: creatureSpace, creatureSpaces }).clear)
        && hasWalkLineClear(area, from, to, {
          owner: options.owner,
          personalSpace,
          checkCreatures: false,
          onlyWhetherClear: true,
          ...(isStep ? { skipRoomCheck: true, steps: 6 } : undefined),
        }).ok;
      known.set(key, clear);
    }
    return clear;
  };

  /** One long stride towards the destination, as far as it is clear. */
  const findStride = (side: number, along: number, isStart: boolean): Successor | undefined => {
    let goalSide = 0;
    let goalAlong = 0;
    if(tolerance >= 2){
      const cells = Math.hypot(side, along);
      goalSide = Math.trunc(side / cells * tolerance * 0.8333333);
      goalAlong = Math.trunc(along / cells * tolerance * 0.8333333);
    }
    if((tolerance < 2 || tolerance * tolerance <= side * side + along * along) && isClear(side, along, isStart, goalSide, goalAlong)){
      return { cost: manhattan(side - goalSide, along - goalAlong), side: goalSide, along: goalAlong };
    }
    let found: Successor | undefined;
    let fraction = 0.5;
    for(let step = 0.25; step > 0.005; step *= 0.5){
      const toSide = Math.trunc(fraction * (goalSide - side)) + side;
      const toAlong = Math.trunc(fraction * (goalAlong - along)) + along;
      if(toSide === side && toAlong === along) continue;
      if(isClear(side, along, isStart, toSide, toAlong)){
        found = { cost: manhattan(side - toSide, along - toAlong), side: toSide, along: toAlong };
        fraction += step;
      }else{
        fraction -= step;
      }
    }
    return found;
  };

  const getSuccessors = (side: number, along: number, spent: number, remaining: number): Successor[] => {
    const isStart = spent === 0 && !startsOnCell;
    if(remaining === 4 || (remaining > 4 && spent % 6 === 4)){
      const stride = findStride(side, along, isStart);
      if(stride) return [stride];
    }
    const successors: Successor[] = [];
    for(let dAlong = -1; dAlong <= 1; dAlong++){
      for(let dSide = -1; dSide <= 1; dSide++){
        if((!dAlong && !dSide) || !isClear(side, along, isStart, side + dSide, along + dAlong)) continue;
        const next = { cost: manhattan(dSide, dAlong), side: side + dSide, along: along + dAlong };
        // Closest to the destination first; of two equally close, the later one.
        const at = successors.findIndex((other) => manhattan(next.side, next.along) <= manhattan(other.side, other.along));
        successors.splice(at < 0 ? successors.length : at, 0, next);
      }
    }
    return successors;
  };

  if(checkCreatures && isDestinationTaken(area, origin, dest, creatureSpace, tolerance, options.owner)) return undefined;

  const visited = new VisitedCells();
  const route: { side: number; along: number }[] = [];
  let cellsLeft = 0;

  const search = (depth: number, spent: number, remaining: number, side: number, along: number): boolean => {
    route.length = depth;
    route.push({ side, along });
    if(!side && !along) return true;
    if(depth > 0 && side * side + along * along <= tolerance * tolerance) return true;
    if(remaining < manhattan(side, along) - tolerance) return false;
    if(visited.makesPointless(side, along, spent, remaining)) return false;
    cellsLeft--;
    let found = false;
    if(cellsLeft > 0){
      for(const next of getSuccessors(side, along, spent, remaining)){
        found = search(depth + 1, spent + next.cost, remaining - next.cost, next.side, next.along);
        if(found || cellsLeft <= 0) break;
      }
    }
    visited.put(side, along, spent, remaining);
    return found;
  };

  for(let extra = 4; extra <= MAX_EXTRA_STEPS; extra += 2){
    cellsLeft = MAX_CELLS_PER_PASS;
    if(!search(0, 0, startAlong + extra, 0, startAlong)) continue;
    const world = route.map((step, index) => position(step.side, step.along, index === 0, new Vector3()));
    return smoothSelection(area, world, options.owner, { coarseMinLength: DENSIFY_MIN_FINE });
  }
  return undefined;
}
