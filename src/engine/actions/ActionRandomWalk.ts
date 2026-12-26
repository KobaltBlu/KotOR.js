import { Vector3 } from "@math";
import { ActionParameterType, ActionStatus, ActionType } from "@core/enums";
import { AILevel } from "@core/enums/module/AILevel";
import { GameObjectConstant } from "@core/enums/module/GameObjectConstant";
import { Action } from "@engine/actions/Action";
import type { Creature } from "@engine/module/creature/Creature";
import { isCreature } from "@engine/module/guards/isCreature";
import { computeHeightAtPoint } from "@engine/pathfinding/openWalkLocation";
import { hasWalkLineClear } from "@engine/pathfinding/walkLineClear";
import { GameState } from "@engine/runtime/GameState";

/** Whole metres a stroll can end from home, along each axis. */
const STROLL_REACH = 7;
/** Seconds between strolls. */
const STROLL_PAUSE_S = 3;
/** Seconds between looks while nobody is around to see the creature. */
const IDLE_PAUSE_S = 15;

const randomOffset = () => Math.floor(Math.random() * (2 * STROLL_REACH + 1)) - STROLL_REACH;

/**
 * ActionRandomWalk class. Strolls to points around the spot where the order was
 * given, with a pause after each, until the queue is cleared.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file ActionRandomWalk.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionRandomWalk extends Action {

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionRandomWalk;

    //PARAMS
    // 0 - float: home x
    // 1 - float: home y
    // 2 - float: home z
    // 3 - dword: area id
  }

  setHome(home: Vector3, areaId: number){
    this.setParameter(0, ActionParameterType.FLOAT, home.x);
    this.setParameter(1, ActionParameterType.FLOAT, home.y);
    this.setParameter(2, ActionParameterType.FLOAT, home.z);
    this.setParameter(3, ActionParameterType.DWORD, areaId);
  }

  update(_delta?: number): ActionStatus {
    if(!isCreature(this.owner) || !this.owner.area){
      return ActionStatus.FAILED;
    }
    const owner = this.owner as Creature;
    const queue = owner.actionQueue;
    const groupId = this.groupId;

    // Orders from older saves carry no home: the creature's own spot stands in.
    const home = this.parameters.length >= 4
      ? new Vector3(this.getParameter<number>(0), this.getParameter<number>(1), this.getParameter<number>(2))
      : owner.position.clone();

    // Anything queued behind a random walk is dropped each time it comes up.
    queue.clear();

    const again = new GameState.ActionFactory.ActionRandomWalk(-1, groupId);
    again.setHome(home, owner.area.id);
    queue.addFront(again);

    const unseen = owner.aiLevel === AILevel.VERY_LOW;
    const pause = new GameState.ActionFactory.ActionWait(-1, groupId);
    pause.setParameter(0, ActionParameterType.FLOAT, unseen ? IDLE_PAUSE_S : STROLL_PAUSE_S);
    queue.addFront(pause);

    const goal = unseen ? undefined : this.pickGoal(owner, home);
    if(goal){
      const move = new GameState.ActionFactory.ActionMoveToPoint(-1, groupId);
      move.setParameter(0, ActionParameterType.FLOAT, goal.x);
      move.setParameter(1, ActionParameterType.FLOAT, goal.y);
      move.setParameter(2, ActionParameterType.FLOAT, goal.z);
      move.setParameter(3, ActionParameterType.DWORD, owner.area.id);
      move.setParameter(4, ActionParameterType.DWORD, GameObjectConstant.OBJECT_INVALID);
      move.setParameter(5, ActionParameterType.INT, 0);
      move.setParameter(6, ActionParameterType.FLOAT, 0);
      move.setParameter(7, ActionParameterType.INT, 0);
      move.setParameter(8, ActionParameterType.FLOAT, 0);
      queue.addFront(move);
    }

    return ActionStatus.COMPLETE;
  }

  /**
   * A point near home that can be walked to in a straight line. A blocked line
   * is shortened by a quarter at a time, down to 30% of it and never below a
   * metre. Without a clear one the creature stays where it is this time.
   */
  private pickGoal(owner: Creature, home: Vector3): Vector3 | undefined {
    const goal = new Vector3(home.x + randomOffset(), home.y + randomOffset(), home.z);
    goal.z = computeHeightAtPoint(owner.area, goal);
    const line = goal.clone().sub(owner.position);
    const length = line.length();
    if(hasWalkLineClear(owner.area, owner.position, goal, { owner }).ok) return goal;
    for(let share = 0.75; share >= 0.3 && share * length >= 1; share *= 0.75){
      goal.copy(line).multiplyScalar(share).add(owner.position);
      if(hasWalkLineClear(owner.area, owner.position, goal, { owner }).ok) return goal;
    }
    return undefined;
  }

}
