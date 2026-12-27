import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { GameState } from "@engine/runtime/GameState";
import { SSFType } from "@core/enums/resource/SSFType";
import { Action } from "@engine/actions/Action";
import { queueMoveIntoUseRange } from "@engine/actions/useRange";
import { setOffMineByUse } from "@engine/actions/minedObject";
import { pickLock, remarkOnLock, reportLockCheck } from "@engine/actions/lockPicking";
import { findKeyForLock } from "@engine/module/lockKey";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { Item } from "@engine/module/Item";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Door } from "@engine/module/door/Door";
import type { Placeable } from "@engine/module/Placeable";
import { SignalEventType } from "@core/enums/events/SignalEventType";
import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";

const FEEDBACK_ALREADY_UNLOCKED = 0xe;
const FEEDBACK_KEY_REQUIRED = 0xf;

/**
 * ActionUnlockObject class.
 *
 * Unlock flow: move into range → unlock animation (door / placeable, 1.5s)
 * + GUI timing bar → attempt unlock / open. Clear UNLOCK_* anim state on
 * finish so OnOpen dialogs are not stuck looping the pick clip.
 *
 * @file ActionUnlockObject.ts
 */
export class ActionUnlockObject extends Action {
  shouted: boolean;
  oItem: Item;
  private animQueued = false;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionUnlockObject;

    //PARAMS
    // 0 - dword: target door or placeable object id
    // 1 - dword: security tools item id (or invalid)
    // 2 - int: active property index (security bonus from item)
  }

  private finishFailed(): ActionStatus {
    GameState.GUITimingBarManager?.stopFor?.(this.owner);
    if(isCreature(this.owner)){
      this.owner.setAnimationState(ModuleCreatureAnimState.IDLE);
    }
    return ActionStatus.FAILED;
  }

  private finishComplete(): ActionStatus {
    GameState.GUITimingBarManager?.stopFor?.(this.owner);
    if(isCreature(this.owner)){
      this.owner.setAnimationState(ModuleCreatureAnimState.IDLE);
    }
    return ActionStatus.COMPLETE;
  }

  /**
   * Self-unlock: no walk, animation or Security roll. Only a key lock stops
   * it; a door also swings open.
   */
  private unlockSelf(): ActionStatus {
    if(this.target !== this.owner) return ActionStatus.FAILED;
    const target = this.target as Door | Placeable;
    if(!target.isLocked()) return ActionStatus.FAILED;
    if(target.keyRequired){
      this.signalFailToOpen();
      return ActionStatus.FAILED;
    }
    target.unlock(this.owner);
    if(isDoor(target)){
      target.openDoor(this.owner);
    }
    return ActionStatus.COMPLETE;
  }

  private signalFailToOpen(){
    const event = new GameState.GameEventFactory.EventSignalEvent();
    event.setCaller(this.getOwner());
    event.setObject(this.target);
    event.setDay(GameState.module.timeManager.pauseDay);
    event.setTime(GameState.module.timeManager.pauseTime);
    event.eventType = SignalEventType.OnFailToOpen;
    GameState.module.addEvent(event);
  }

  update(delta: number = 0): ActionStatus {
    this.target = this.getParameter<GameObject>(0);
    this.oItem = this.getParameter<Item>(1);

    if(!isDoor(this.target) && !isPlaceable(this.target)){
      return this.finishFailed();
    }

    // A door or placeable can only unlock itself. Scripts use this as
    // AssignCommand(oDoor, ActionUnlockObject(oDoor)) to open a plot lock
    // (e.g. the Undercity elevator after the guard checks your papers).
    if(isDoor(this.owner) || isPlaceable(this.owner)){
      return this.unlockSelf();
    }
    
    if(!isCreature(this.owner)) return this.finishFailed();

    if(queueMoveIntoUseRange(this.owner, this.target, this.groupId)){
      return ActionStatus.IN_PROGRESS;
    }

    if(!this.shouted){
      this.shouted = true;
      remarkOnLock(this.owner, SSFType.UNLOCK);
    }

    this.owner.force = 0;
    this.owner.speed = 0;
    this.owner.setFacingObject(this.target);

    // Queue unlock animation, then resume for the lock check.
    if(!this.animQueued){
      this.animQueued = true;

      if(!this.owner.isSimpleCreature()){
        const animId = isDoor(this.target)
          ? ModuleCreatureAnimState.UNLOCK_DOOR
          : ModuleCreatureAnimState.UNLOCK_CONTAINER;
        const playAnim = new GameState.ActionFactory.ActionPlayAnimation();
        playAnim.setParameter(0, ActionParameterType.INT, animId);
        playAnim.setParameter(1, ActionParameterType.FLOAT, 1.0);
        playAnim.setParameter(2, ActionParameterType.FLOAT, 1.5);
        this.owner.actionQueue.addFront(playAnim);
      }

      // Player only: a 1500 ms timing bar, unlock type, and its sound.
      if(this.owner === GameState.PartyManager.getCurrentPlayer()){
        this.target.audioEmitter?.playSound('gui_lockpick');
        GameState.GUITimingBarManager?.startMs?.(0x5dc, 'Unlock', this.owner, 8);
      }
      return ActionStatus.IN_PROGRESS;
    }

    if(setOffMineByUse(this.target, this.owner)){
      return this.finishFailed();
    }

    // Whoever carries the key simply opens it.
    if(this.target.isLocked() && findKeyForLock(this.owner, this.target.keyName)){
      this.target.use(this.owner);
      return this.finishComplete();
    }

    if(!this.target.isLocked()){
      GameState.FeedbackMessageManager?.SendFeedbackMessage?.(FEEDBACK_ALREADY_UNLOCKED);
      return this.finishFailed();
    }

    // Nothing but its key opens this lock; the tool is kept.
    if(this.target.keyRequired){
      this.signalFailToOpen();
      GameState.FeedbackMessageManager?.SendFeedbackMessage?.(FEEDBACK_KEY_REQUIRED);
      reportLockCheck(this.owner, { roll: 0, rank: 0, dc: 0 }, this.target);
      this.owner.playSoundSet(SSFType.UNLOCK_FAIL);
      return this.finishFailed();
    }

    // K1 tells nobody about a failed pick; TSL runs the lock's OnFailToOpen.
    if(!pickLock(this.owner, this.target, this.oItem) && GameState.GameKey === GameEngineType.TSL){
      this.signalFailToOpen();
    }

    return this.finishComplete();
  }

}
