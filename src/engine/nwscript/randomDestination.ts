import { Vector3 } from "@math";
import type { Creature } from "@engine/module/creature/Creature";
import { computeHeightAtPoint } from "@engine/pathfinding/openWalkLocation";
import { hasWalkLineClear } from "@engine/pathfinding/walkLineClear";

/** Lines tried before the creature's own spot is given. */
const TRIES = 22;
/** A line cut shorter than this is swung round and starts over at full length. */
const SHORTEST_LINE = 2.5;

/**
 * GetRandomDestination: a spot up to `range` whole metres away along each axis
 * that the creature can walk to in a straight line. A blocked line is cut by a
 * quarter at a time, then turned back or to one side.
 */
export function randomDestination(creature: Creature, range: number): Vector3 {
  const { area, position } = creature;
  if(!area) return new Vector3();
  const reach = Math.abs(Math.trunc(range));
  if(!reach) return position.clone();

  const offset = () => Math.floor(Math.random() * 2 * reach) - reach;
  const goal = new Vector3(position.x + offset(), position.y + offset(), position.z);
  goal.z = computeHeightAtPoint(area, goal);
  const heading = goal.clone().sub(position);
  const fullLength = heading.length();
  heading.normalize();

  let length = fullLength;
  for(let i = 0; i < TRIES; i++){
    if(hasWalkLineClear(area, position, goal, { owner: creature }).ok) return goal;
    length *= 0.75;
    if(length < SHORTEST_LINE){
      const turn = Math.floor(Math.random() * 3);
      if(turn === 0) heading.negate();
      else if(turn === 1) heading.set(-heading.y, heading.x, 0);
      else heading.set(heading.y, -heading.x, 0);
      length = fullLength;
    }
    if(length < 1) break;
    goal.copy(heading).multiplyScalar(length).add(position);
  }
  return position.clone();
}
