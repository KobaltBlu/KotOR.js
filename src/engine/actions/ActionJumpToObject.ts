import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { Action } from "@engine/actions/Action";
import { GameState } from "@engine/runtime/GameState";
import {
  classifyJumpDestination,
  jumpFacingFromOrientation,
} from "@engine/movement/jumpDestination";
import { getDoorNearestActionPoint } from "@engine/combat/nearestActionPoint";
import { isDoor } from "@engine/module/guards/isDoor";
import { isWaypoint } from "@engine/module/guards/isWaypoint";
import { applyAddToArea, applyLocalJump } from "@engine/actions/ActionJumpToPoint";
import { findOpenWalkLocation } from "@engine/pathfinding/openWalkLocation";
import { getPathPersonalSpace } from "@engine/combat/attackRange";

import { isCreature } from "@engine/module/guards/isCreature";
import { Vector3 } from "@math";
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';

const _jumpCenter = new Vector3();
const _jumpSafe = new Vector3();

/**
 * ActionJumpToObject — teleports the actor to an object.
 * Always searches for a safe landing within radius 20. Param 1
 * (requireLineOfSight) gates offset candidates. Search failure → FAILED.
 *
 * @file ActionJumpToObject.ts
 */
export class ActionJumpToObject extends Action {

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionJumpToObject;

    //PARAMS
    // 0 - dword: target object id
    // 1 - int: requireLineOfSight for safe-location offsets (default 1)
  }

  /**
   * Where to land and which way to face there. A door is jumped to in front of
   * its use point, facing away from the door; a waypoint gives its own
   * direction; anything else leaves the creature facing east.
   */
  private placeAtTarget(target: GameObject, personalSpace: number, out: Vector3): number {
    out.copy(target.position);
    const facing = target.rotation?.z ?? 0;
    if(isWaypoint(target)) return facing;
    if(!isDoor(target)) return jumpFacingFromOrientation(0, 0);

    const forwardX = -Math.sin(facing);
    const forwardY = Math.cos(facing);
    out.x -= forwardX;
    out.y -= forwardY;
    out.copy(getDoorNearestActionPoint(target, out, personalSpace));
    out.x -= forwardX * personalSpace * 2;
    out.y -= forwardY * personalSpace * 2;
    return jumpFacingFromOrientation(out.x - target.position.x, out.y - target.position.y);
  }

  update(delta: number = 0): ActionStatus {
    this.target = this.getParameter<GameObject>(0);

    if(!this.target)
      return ActionStatus.FAILED;

    if(!isCreature(this.owner)){
      return ActionStatus.FAILED;
    }

    const destArea = this.target.area;
    const classified = classifyJumpDestination(
      this.owner.area,
      destArea,
      GameState.module?.filename || ''
    );

    if(classified.kind === 'loadModule' && classified.moduleName){
      const pc = GameState.PartyManager.getCurrentPlayer?.() || GameState.PartyManager?.party?.[0];
      if(this.owner === pc || this.owner.controlled){
        const rot = this.target.getRotationFromBearing?.() || this.target.rotation;
        ModuleLoadCoordinator.LoadModuleWithJumpSpawn(classified.moduleName.toLowerCase(), {
          x: this.target.position.x,
          y: this.target.position.y,
          z: this.target.position.z,
          ox: rot?.x ?? 0,
          oy: rot?.y ?? 1,
        });
        return ActionStatus.COMPLETE;
      }
      return ActionStatus.FAILED;
    }

    if(classified.kind === 'reattach' && classified.area){
      applyAddToArea(this.owner, classified.area);
    }

    // Default true — offset hits must have a clear line to the center.
    const requireLineOfSight = (this.getParameter<number>(1) ?? 1) !== 0;
    const area = this.owner.area || this.target.area;
    const facing = this.placeAtTarget(this.target, getPathPersonalSpace(this.owner), _jumpCenter);

    if(!findOpenWalkLocation(area, _jumpCenter, _jumpSafe, {
      radius: 20,
      personalSpace: getPathPersonalSpace(this.owner),
      owner: this.owner,
      requireLineOfSight,
      allowPartyCreatures: false,
    })){
      return ActionStatus.FAILED;
    }

    applyLocalJump(
      this.owner,
      _jumpSafe.x,
      _jumpSafe.y,
      _jumpSafe.z,
      facing
    );

    const leader = GameState.PartyManager?.party?.[0];
    if(this.owner === leader){
      GameState.PartyManager.resetFollowPath(this.owner);
    }

    return ActionStatus.COMPLETE;
  }
}
