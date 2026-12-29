import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { SkillType } from "@core/enums/nwscript/SkillType";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { Action } from "@engine/actions/Action";
import { isOwnerDown } from "@engine/actions/ownerDown";
import { isInUseRange, queueMoveIntoUseRange } from "@engine/actions/useRange";
import { reportLockCheck, signalFailToOpen } from "@engine/actions/lockPicking";

import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { sendFeedbackTo } from "@engine/combat/combatLog";
import { FEEDBACK_KEY_REQUIRED, FEEDBACK_KEY_USED, findKeyForLock, removeUsedKey } from "@engine/module/lockKey";
import type { Door } from "@engine/module/door/Door";
import type { Placeable } from "@engine/module/Placeable";

/**
 * ActionLockObject class.
 *
 * lock-object action
 * — move into use range → 1.5 s of work with a timing bar → the key, or
 * Security vs CloseLockDC. A door or placeable can only lock itself.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file ActionLockObject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionLockObject extends Action {

  private animQueued = false;

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionLockObject;

    //PARAMS
    // 0 - dword: oTarget (door or placeable object id to lock)
  }

  private finish(status: ActionStatus): ActionStatus {
    GameState.GUITimingBarManager?.stopFor?.(this.owner);
    return status;
  }

  update(_delta: number = 0): ActionStatus {
    if(isOwnerDown(this.owner)) return this.finish(ActionStatus.FAILED);
    if(isCreature(this.owner)) this.owner.activityManager?.(2);

    this.target = this.getParameter<GameObject>(0);

    if(!isDoor(this.target) &&
       !isPlaceable(this.target)){
      return this.finish(ActionStatus.FAILED);
    }

    if(!isCreature(this.owner)) return this.finish(this.lockByObject(this.target));

    if(!this.animQueued){
      if(queueMoveIntoUseRange(this.owner, this.target, this.groupId)){
        return ActionStatus.IN_PROGRESS;
      }
      this.animQueued = true;
      this.owner.setFacingObject(this.target);
      this.owner.force = 0;

      // : door 0x2790 (UNLOCK_DOOR), placeable 0x2793 (UNLOCK_CONTAINER)
      const animId = isDoor(this.target) ? 0x2790 : 0x2793;
      const playAnim = new GameState.ActionFactory.ActionPlayAnimation();
      playAnim.setParameter(0, ActionParameterType.INT, animId);
      playAnim.setParameter(1, ActionParameterType.FLOAT, 1.0);
      playAnim.setParameter(2, ActionParameterType.FLOAT, 1.5);
      playAnim.setParameter(3, ActionParameterType.INT, 1);
      this.owner.actionQueue.addFront(playAnim);

      // StartGuiTimingBar(this, 0x5dc, 8) — 1500 ms, type 8
      if(this.owner === GameState.PartyManager.getCurrentPlayer()){
        GameState.GUITimingBarManager?.startMs?.(0x5dc, 'Lock', this.owner, 8);
      }
      return ActionStatus.IN_PROGRESS;
    }

    // The work is done; whether it does anything is only settled now.
    if(!isInUseRange(this.owner, this.target) || this.target.isLocked()){
      return this.finish(ActionStatus.COMPLETE);
    }

    // The key locks it without a skill check.
    if(this.tryLockWithKey(this.owner, this.target)) return this.finish(ActionStatus.COMPLETE);

    if(this.target.keyRequired){
      signalFailToOpen(this.owner, this.target);
      sendFeedbackTo(this.owner, FEEDBACK_KEY_REQUIRED);
      return this.finish(ActionStatus.FAILED);
    }

    // Security skill + d20 vs CloseLockDC (: no WIS/2; DC min 1)
    const skill = this.owner.getSkillLevel(SkillType.SECURITY) | 0;
    const roll = this.owner.combatData?.combatState ? ((Math.random() * 20) | 0) + 1 : 20;
    const dc = Math.max(1, this.target.closeLockDC | 0);
    if(skill + roll >= dc){
      this.target.lock(this.owner);
    }
    reportLockCheck(this.owner, { roll, rank: skill, dc });

    return this.finish(ActionStatus.COMPLETE);
  }

  /** A door or placeable has no hands: it can lock itself and nothing else. */
  private lockByObject(target: Door | Placeable): ActionStatus {
    if(target.isLocked()) return ActionStatus.COMPLETE;
    if(target.keyRequired){
      signalFailToOpen(this.owner, target);
      return ActionStatus.FAILED;
    }
    if(target !== this.owner) return ActionStatus.FAILED;
    target.lock(this.owner);
    return ActionStatus.COMPLETE;
  }

  /** Turning the key is quiet: the OnLock script only runs for a picked lock. */
  private tryLockWithKey(owner: Creature, target: Door | Placeable): boolean {
    const key = findKeyForLock(owner, target.keyName);
    if(!key) return false;

    target.setLocked(true);
    sendFeedbackTo(owner, FEEDBACK_KEY_USED);
    if(target.autoRemoveKey) removeUsedKey(owner, key);
    return true;
  }

}
