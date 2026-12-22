import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { GameState } from "@engine/runtime/GameState";
import { SSFType } from "@core/enums/resource/SSFType";
import { Action } from "@engine/actions/Action";
import { queueMoveIntoUseRange } from "@engine/actions/useRange";
import { setOffMineByUse } from "@engine/actions/minedObject";
import type { Item } from "@engine/module/Item";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Door } from "@engine/module/door/Door";
import type { Placeable } from "@engine/module/Placeable";
import { SkillType } from "@core/enums/nwscript/SkillType";
import { GameEffectDurationType } from "@core/enums/effects/GameEffectDurationType";
import { ModuleItemProperty } from "@core/enums/module/ModuleItemProperty";
import { SignalEventType } from "@core/enums/events/SignalEventType";
import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";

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
  usedItem: boolean;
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
    
    if(!this.shouted){
      this.shouted = true;
      this.owner.playSoundSet(SSFType.UNLOCK);
    }

    if(isCreature(this.owner) &&
       queueMoveIntoUseRange(this.owner, this.target, this.groupId)){
      return ActionStatus.IN_PROGRESS;
    }

    if(this.oItem && !this.usedItem){
      for(let i = 0, len = this.oItem.properties.length; i < len; i++){
        let property = this.oItem.properties[i];
        if(!property.isUseable()){ continue; }
  
        if(property.is(ModuleItemProperty.ThievesTools)){
          const effect = new GameState.GameEffectFactory.EffectSkillIncrease();
          effect.setCreator(this.owner);
          effect.setSpellId(-1);
          effect.setInt(0, SkillType.SECURITY);
          effect.setInt(1, property.getValue());
          effect.setInt(2, GameState.SWRuleSet.racialTypeCount);
          this.owner.addEffect(effect.initialize(), GameEffectDurationType.TEMPORARY, 3);
        }
      }
      this.usedItem = true;
    }

    if(isCreature(this.owner)){
      this.owner.force = 0;
      this.owner.speed = 0;
      this.owner.setFacingObject(this.target);
    }

    // Queue unlock animation, then resume for the lock check.
    if(!this.animQueued){
      this.animQueued = true;
      this.target.audioEmitter.playSound('gui_lockpick');

      if(isCreature(this.owner) && !this.owner.isSimpleCreature()){
        const animId = isDoor(this.target)
          ? ModuleCreatureAnimState.UNLOCK_DOOR
          : ModuleCreatureAnimState.UNLOCK_CONTAINER;
        const playAnim = new GameState.ActionFactory.ActionPlayAnimation();
        playAnim.setParameter(0, ActionParameterType.INT, animId);
        playAnim.setParameter(1, ActionParameterType.FLOAT, 1.0);
        playAnim.setParameter(2, ActionParameterType.FLOAT, 1.5);
        this.owner.actionQueue.addFront(playAnim);
      }

      // Player timing bar: 1500 ms, unlock type.
      if(this.owner === GameState.PartyManager.getCurrentPlayer()){
        GameState.GUITimingBarManager?.startMs?.(0x5dc, 'Unlock', this.owner, 8);
      }
      return ActionStatus.IN_PROGRESS;
    }

    if(setOffMineByUse(this.target, this.owner)){
      return this.finishFailed();
    }

    const unlocked = (this.target as any).attemptUnlock(this.owner);
    if(!unlocked){
      this.signalFailToOpen();
    }

    if(this.oItem && !GameState.infiniteUses){
      if(this.oItem.charges > 1){
        this.oItem.charges -= 1;
      }else{
        this.owner.removeItem(this.oItem, 1);
      }
    }

    return this.finishComplete();
  }

}
