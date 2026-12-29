import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Action } from "@engine/actions/Action";
import { bagOf, withBag, withStandIn } from "@engine/multiplayer/bags/guestBags";
import { withPrivateSpeaker } from "@engine/multiplayer/private-talks/privateTalk";

/** How long the orders of one object may take in one update before the rest wait for the next. */
const UPDATE_BUDGET_MS = 1;
/** Past this many orders the oldest ones are dropped; past the second limit, all of them. */
const CROWDED_QUEUE = 500;
const OVERFULL_QUEUE = 1000;
/** Orders that put the object somewhere else; what follows waits for the next update. */
const ENDS_UPDATE: ReadonlySet<ActionType> = new Set([
  ActionType.ActionMoveToPoint,
  ActionType.ActionJumpToPoint,
  ActionType.ActionJumpToObject,
  ActionType.ActionDrive,
]);

/**
 * ActionQueue class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ActionQueue.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionQueue extends Array {

  static AUTO_INCREMENT_GROUP_ID = 0xFFFF;
  static MAX_GROUP_ID = 0xFFFE;
  
  NEXT_GROUP_ID: number = 0;
  nextGroupId: number;
  lastGroupId: number;
  owner: any;

  /**
   * ActionQueue
   * initializes a new ActionQueue object
   *
   * @param...items - an array of actions to initialize the queue with
   * @returns void
   *
   */
  constructor(...items: any[]){
    super(...items);
    this.nextGroupId = 1;
    this.lastGroupId = 0;
    this.owner = undefined;
  }

  /**
   * set the owner object of the queue
   *
   * @param owner - the owner GameObject
   * @returns void
   *
   */
  setOwner( owner: GameObject ){
    this.owner = owner;
  }

  /**
   * add action to the back of the queue
   *
   * @param actionNode - the action node to add
   * @returns void
   *
   */
  add( actionNode: Action ){
    if(!actionNode){ return; }
    actionNode.owner = this.owner;
    actionNode.queue = this;
    this.#processGroupId(actionNode);
    this.#startsToWalk(actionNode);
    super.push( actionNode );
  }

  /**
   * Add the supplied action to the front of the queue
   *
   * @param actionNode - the action node to add
   * @returns void
   *
   */
  addFront( actionNode: Action ){
    if(!actionNode){ return; }
    actionNode.owner = this.owner;
    actionNode.queue = this;
    this.#processGroupId(actionNode);
    this.#startsToWalk(actionNode);
    super.unshift( actionNode );
  }

  /** Whoever sets off somewhere stops keeping an eye on its opponent. */
  #startsToWalk(actionNode: Action){
    if(actionNode.type === ActionType.ActionMoveToPoint) this.owner?.releaseFacingLock?.();
  }

  /**
   * handles the groupId parameter.
   * It can either be set to auto increment or use the value passed as it's groupId
   *
   * @param actionNode - the action node to push
   * @returns void
   *
   */
  #processGroupId(actionNode: Action){
    let newGroupId = actionNode.groupId;
    if(newGroupId < 0 || newGroupId > 0xFFFF){
      console.warn('Invalid GroupID', newGroupId);
      newGroupId = 0xFFFF;
    }
    if(newGroupId == ActionQueue.AUTO_INCREMENT_GROUP_ID){
      newGroupId = this.nextGroupId;
      if(newGroupId >= ActionQueue.MAX_GROUP_ID){
        newGroupId = this.lastGroupId = 0;
        this.nextGroupId = 1;
      }else{
        this.lastGroupId = newGroupId;
        this.nextGroupId++;
      }
      actionNode.groupId = newGroupId;
    }else if(actionNode.groupId == ActionQueue.MAX_GROUP_ID){
      actionNode.groupId = this.lastGroupId;
    }else{
      actionNode.groupId = newGroupId;
    }
  }


  /**
   * push the actionNode into the queue
   *
   * @param actionNode - the action node to push
   * @returns void
   *
   */
  //@ts-expect-error
  push( actionNode: Action ){
    this.add( actionNode );
  }

  /**
   * shifts the actionNode to the beginning of the queue
   *
   * @param actionNode - the action node to push
   * @returns void
   *
   */
  //@ts-expect-error
  unshift( actionNode: Action ){
    this.addFront( actionNode );
  }

  /**
   * Runs the queue: orders that finish at once let the next one start in the
   * same update, until one takes time or the update has run long enough.
   *
   * @param delta - deltaTime
   * @returns void
   *
   */
  process( delta: number = 0 ){
    const startedAt = performance.now();
    while(this.length){
      const action: Action = this[0];
      action.owner = this.owner;
      const status = withPrivateSpeaker(action.privateSpeaker, () => withStandIn(action.stoodInFor, () => withBag(action.bag ?? bagOf(this.owner), () => action.update( delta ))));
      if(status == ActionStatus.IN_PROGRESS) break;

      // It may no longer be at the head if it put others in front of itself.
      const index = this.indexOf(action);
      if(index >= 0){
        this.splice(index, 1).map( (a: Action) => a.dispose() );
      }
      // WAITING handed over to another order, which always starts right away.
      if(status == ActionStatus.WAITING) continue;
      if(action.type !== ActionType.ActionPhysicalAttacks) this.owner?.releaseFacingLock?.();

      // This update's time is spent; the next order starts from here.
      delta = 0;
      if(ENDS_UPDATE.has(action.type)) break;
      if(performance.now() - startedAt > UPDATE_BUDGET_MS) break;
    }
    this.trim();
  }

  /** An object that is given orders faster than it can follow them loses the oldest. */
  private trim(){
    while(this.length > CROWDED_QUEUE && this[0].clearable !== false){
      this.shift()?.dispose();
    }
    if(this.length > OVERFULL_QUEUE) this.clear();
  }

  /**
   * clears all actions from the queue
   *
   * @returns void
   *
   */
  clear(){
    this.owner?.releaseFacingLock?.();
    this.splice(0, this.length).map( (a: Action) => a.dispose() );
  }

  /**
   * removes the action from the queue
   *
   * @param actionNode - node to remove
   * @returns void
   *
   */
  clearAction(action: Action){
    if(action){
      const index = this.indexOf(action);
      if(index >= 0){
        this.splice(index, 1).map( (a: Action) => a.dispose() );
        this.clearActionsByGroupId(action.groupId);
      }
    }
  }

  /**
   * removes actions with the supplied groupId from the queue
   *
   * @param groupId - groupId to remove
   * @returns void
   *
   */
  clearActionsByGroupId(groupId: number = -1){
    if(groupId < 0) return;
    let index = this.length;
    while(index--){
      const action = this[index];
      if(action && action.groupId == groupId){
        this.splice(index, 1).map( (a: Action) => a.dispose() );
      }
    }
  }

  actionTypeExists(actionType: ActionType){
    return this.findIndex( (a: Action) => a.type == actionType ) >= 0;
  }

}