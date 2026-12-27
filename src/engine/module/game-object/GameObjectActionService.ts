import { Vector3 } from "@math";
import { ActionParameterType } from '@core/enums/actions/ActionParameterType';
import { CombatMode } from '@core/enums/combat/CombatMode';
import { ActionType } from '@core/enums/actions/ActionType';
import { GameObjectConstant } from '@core/enums/module/GameObjectConstant';
import { GFFField } from '@core/resource/GFFField';
import type { CombatRoundAction } from '@engine/combat';
import { EngineDebugType } from '@engine/enums/engine';
import { resolveScriptAnimationConstant } from '@engine/module/animation/resolveScriptAnimationConstant';
import type { GameObject } from '@engine/module/game-object/GameObject';
import { isCreature } from '@engine/module/guards/isCreature';
import { canFaceToward } from '@engine/module/facingMinDistance';
import { yawToward } from '@engine/movement/facing';
import { ActionListSerializer } from '@engine/module/serialization/ActionListSerializer';
import type { NWScriptInstance } from '@engine/nwscript/NWScriptInstance';
import type { ComputedPath } from '@engine/pathfinding';
import type EngineLocation from '@engine/runtime/EngineLocation';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';

export class GameObjectActionService {
  private computedPath: ComputedPath;

  constructor(
    private readonly host: GameObject,
    private readonly runtime: GameObjectRuntimeContext = getDefaultRuntimeContext(),
  ) {}

  /**
   * Orders that aren't the game's own clean-up (`skipUnclearable`) leave an
   * object that can't be commanded alone.
   */
  clearAllActions(skipUnclearable = false){
    if(skipUnclearable && this.refusesOrders()) return;
    if(skipUnclearable) this.host.combatRound?.clearAllAttacks?.();
    const cleared: ActionType[] = [];
    // An endless pause, such as a knockdown's, ends only with its cause.
    if(skipUnclearable && this.host.combatRound?.roundPaused && !this.host.combatRound.infinitePause){
      this.host.combatRound.resetCombatAnimations?.(0);
    }
    this.host.setComputedPath(undefined);
    this.runtime.onActionsCleared?.(this.host);
    // Only creatures have anything to hold on to: an entrance, an exit or a
    // power already being used. Waits and conversation orders go like the rest.
    if(skipUnclearable && isCreature(this.host)){
      for(let i = this.host.actionQueue.length - 1; i >= 0; i--){
        const action = this.host.actionQueue[i];
        if(typeof action.clearable === 'undefined' || action.clearable){
          this.host.actionQueue.splice(i, 1).map((queued) => queued.dispose());
          this.onOrderCleared(action.type);
          cleared.push(action.type);
        }
      }
    }else{
      for(let i = 0; i < this.host.actionQueue.length; i++){
        this.onOrderCleared(this.host.actionQueue[i].type);
        cleared.push(this.host.actionQueue[i].type);
      }
      this.host.actionQueue.clear();
    }
    // Equipment changes waiting behind a dropped attack, power or item go ahead now.
    if(cleared.some((type) => this.releasesPendingEquipment(type))){
      this.host.combatRound?.processPendingCombatActions?.();
    }
    if(!skipUnclearable) this.host.combatRound?.clearActions?.();
    this.runtime.cancelTimingBarFor?.(this.host);
    if((this.host as { foundEnemyCreature?: unknown }).foundEnemyCreature !== undefined){
      (this.host as { foundEnemyCreature?: unknown }).foundEnemyCreature = undefined;
    }
    (this.host as any).clearLocomotionState?.(true);
  }

  private releasesPendingEquipment(type: ActionType): boolean {
    return type === ActionType.ActionPhysicalAttacks ||
      type === ActionType.ActionCastSpell ||
      type === ActionType.ActionItemCastSpell ||
      type === ActionType.ActionStanceTotalDefense;
  }

  private onOrderCleared(type: ActionType){
    // A conversation waiting for a resume that is now gone carries on.
    if(type === ActionType.ActionResumeDialog) this.runtime.onResumeCleared?.(this.host);
    if(!isCreature(this.host)) return;
    this.host.combatData?.onOrderCleared?.(type);
    if(type === ActionType.ActionMoveToPoint) this.host.attackApproach = undefined;
    if(type === ActionType.ActionCounterSpell) this.host.setCombatMode(CombatMode.NONE, true);
  }

  /** An object that can't be commanded takes no new orders. */
  refusesOrders(): boolean {
    return this.host.getCommadable?.() === false;
  }

  cancelLocomotionActions(){
    let cancelled = false;
    for(let i = this.host.actionQueue.length - 1; i >= 0; i--){
      const action = this.host.actionQueue[i];
      if(!action) continue;
      if([
        ActionType.ActionMoveToPoint,
        ActionType.ActionFollowLeader,
        ActionType.ActionForceFollowObject,
        ActionType.ActionDrive,
        ActionType.ActionJumpToPoint,
        ActionType.ActionJumpToObject,
        ActionType.ActionRandomWalk,
      ].includes(action.type)){
        cancelled = true;
        this.host.actionQueue.splice(i, 1).map((queued) => queued.dispose());
      }
    }
    this.host.setComputedPath(undefined);
    if(cancelled && isCreature(this.host)) this.host.attackApproach = undefined;
    // Steering by hand cancels every frame; with no order to cancel, the walk or run goes on.
    (this.host as any).clearLocomotionState?.(false, !cancelled);
  }

  clearCombatAction(combatAction: CombatRoundAction = undefined){
    if(combatAction) return this.host.combatRound.clearAction(combatAction);
    if(this.host.combatRound?.action){
      this.host.combatRound.action = undefined;
      return true;
    }
    return false;
  }

  clearCombatActionAtIndex(index: number = 0): boolean {
    if(index < 0 || !this.host.combatRound?.scheduledActionList?.length) return false;
    if(index >= this.host.combatRound.scheduledActionList.length) return false;
    return !!this.host.combatRound.scheduledActionList.splice(index, 1).length;
  }

  actionPlayAnimation(anim: number | string = 0, speed = 1, time = 1){
    if(typeof anim === 'string') throw 'anim cannot be a string!';
    const constant = resolveScriptAnimationConstant(anim);
    if(constant < 10000){
      console.error('actionPlayAnimation', constant, anim);
      return;
    }
    const action = this.runtime.createAction('ActionPlayAnimation');
    action.setParameter(0, ActionParameterType.INT, constant);
    action.setParameter(1, ActionParameterType.FLOAT, speed || 1);
    action.setParameter(2, ActionParameterType.FLOAT, time);
    this.host.actionQueue.add(action);
  }

  actionDialogObject(target: GameObject, dialogResRef = '', ignoreStartRange = true, bPrivate = 0, nConvoType = 1, ignoreObjectNames: string[] = [], barkScreenX: number = -1, barkScreenY: number = -1, bUseLeader: boolean = false){
    if(this.refusesOrders()) return;
    const action = this.runtime.createAction('ActionDialogObject');
    // A script may name somebody who isn't there: the order then fails in its turn.
    action.setParameter(0, ActionParameterType.DWORD, target?.id ?? GameObjectConstant.OBJECT_INVALID);
    action.setParameter(1, ActionParameterType.STRING, dialogResRef);
    action.setParameter(2, ActionParameterType.INT, bPrivate ? 1 : 0);
    action.setParameter(3, ActionParameterType.INT, nConvoType);
    action.setParameter(4, ActionParameterType.INT, ignoreStartRange ? 1 : 0);
    action.setParameter(5, ActionParameterType.DWORD,
      bUseLeader && this.runtime.getGameKey() === 'k2' && this.runtime.getParty?.()?.[0]
        ? this.runtime.getParty()[0].id
        : GameObjectConstant.OBJECT_INVALID);
    for(let i = 0; i < 6; i++){
      action.setParameter(6 + i, ActionParameterType.STRING, ignoreObjectNames[i] ?? '');
    }
    action.setParameter(12, ActionParameterType.INT, barkScreenX);
    action.setParameter(13, ActionParameterType.INT, barkScreenY);
    action.setParameter(14, ActionParameterType.INT, bUseLeader ? 1 : 0);
    console.log('GameObject.actionDialogObject', action);
    this.host.actionQueue.add(action);
  }

  actionUseObject(object: GameObject){
    if(this.refusesOrders()) return;
    const action = this.runtime.createAction('ActionUseObject');
    action.setParameter(0, ActionParameterType.DWORD, object.id);
    this.host.actionQueue.add(action);
  }

  actionOpenDoor(door: GameObject){
    if(this.refusesOrders()) return;
    const action = this.runtime.createAction('ActionOpenDoor');
    action.setParameter(0, ActionParameterType.DWORD, door.id);
    action.setParameter(1, ActionParameterType.INT, 0);
    this.host.actionQueue.add(action);
  }

  actionCloseDoor(door: GameObject){
    if(this.refusesOrders()) return;
    const action = this.runtime.createAction('ActionCloseDoor');
    action.setParameter(0, ActionParameterType.DWORD, door.id);
    action.setParameter(1, ActionParameterType.INT, 0);
    this.host.actionQueue.add(action);
  }

  actionWait(time = 0){
    const action = this.runtime.createAction('ActionWait');
    action.setParameter(0, ActionParameterType.FLOAT, time);
    this.host.actionQueue.add(action);
  }

  doCommand(script: NWScriptInstance){
    const action = this.runtime.createAction('ActionDoCommand');
    action.setParameter(0, ActionParameterType.SCRIPT_SITUATION, script);
    this.host.actionQueue.add(action);
  }

  getComputedPath(){
    return this.computedPath;
  }

  setComputedPath(computedPath: ComputedPath){
    if(this.computedPath) this.computedPath.dispose();
    this.computedPath = computedPath;
    if(!this.computedPath) return;
    this.computedPath.owner = this.host;
    if(this.host.context?.debug[EngineDebugType.PATH_FINDING]){
      this.computedPath.enableHelper = true;
    }
    this.computedPath.buildHelperLine();
  }

  JumpToLocation(location: EngineLocation){
    if(!location) return;
    if(isCreature(this.host)){
      const action = this.runtime.createAction('ActionJumpToPoint');
      action.setParameter(0, ActionParameterType.FLOAT, location.position.x);
      action.setParameter(1, ActionParameterType.FLOAT, location.position.y);
      action.setParameter(2, ActionParameterType.FLOAT, location.position.z);
      action.setParameter(3, ActionParameterType.DWORD, location.area?.id ?? this.host.area?.id ?? 0);
      action.setParameter(4, ActionParameterType.INT, 1);
      action.setParameter(5, ActionParameterType.FLOAT, 20.0);
      action.setParameter(6, ActionParameterType.FLOAT, location.rotation.x);
      action.setParameter(7, ActionParameterType.FLOAT, location.rotation.y);
      action.owner = this.host;
      action.update(0);
      return;
    }
    this.host.position.copy(location.position);
    this.host.markCollisionMatrixDirty('position');
    this.host.computeBoundingBox();
    this.host.setFacing(-Math.atan2(location.rotation.x, location.rotation.y) + Math.PI / 2, true);
    this.host.collisionManager.groundFace = undefined;
    this.host.collisionManager.lastGroundFace = undefined;
  }

  /**
   * Face a point. Creatures turn toward it; other objects snap. A point on
   * top of the object has no direction, so the facing is kept.
   */
  FacePoint(point = new Vector3()){
    const { x, y } = this.host.position;
    if(!canFaceToward(x, y, point.x, point.y)) return;
    this.host.setFacing(yawToward(x, y, point.x, point.y), !isCreature(this.host));
  }

  loadActionList(){
    try{
      if(!this.host.template?.RootNode) return;
      ActionListSerializer.deserialize(
        this.host as any,
        this.host.template.RootNode,
        (struct) => this.runtime.actionFromStruct(struct),
      );
    }catch(error: any){
      console.error(error);
    }
  }

  actionQueueToActionList(){
    return ActionListSerializer.writeField(
      { addField: (field: GFFField) => field },
      this.host as any,
    );
  }
}
