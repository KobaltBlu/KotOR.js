import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionType } from "@core/enums/actions/ActionType";
import { Action } from "@engine/actions/Action";
import { CombatActionType } from "@core/enums/combat/CombatActionType";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { GameObjectConstant } from "@core/enums";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { isThrownOrLaunchedItemType } from "@engine/combat/itemCastGrenade";
import { GameState } from "@engine/runtime/GameState";
import { CombatRound } from "@engine/combat/CombatRound";
import type { CombatRoundAction } from "@engine/combat/CombatRoundAction";
import { isStealthyPower } from "@engine/combat/spellCastGates";
import { resolveSpellCastTarget, parseForceMenuIndex } from "@engine/combat/spellSelfTarget";
import { isCreature } from "@engine/module/guards/isCreature";
import { isGameObject } from "@engine/module/guards/isGameObject";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";
import { signalFailToOpen } from "@engine/actions/lockPicking";
import { isForcePushRecovering } from "@engine/pathfinding/forcePushLoco";
import { GameEffectSetStateType } from "@core/enums/effects/GameEffectSetStateType";
import { getActiveSetStateType } from "@engine/effects/setStateEffect";
import type { Creature } from "@engine/module/creature/Creature";

const COMMANDED_ACTIONS: ReadonlySet<number> = new Set([
  CombatActionType.ATTACK,
  CombatActionType.ATTACK_USE_FEAT,
  CombatActionType.CAST_SPELL,
  CombatActionType.ITEM_CAST_SPELL,
]);

function attacksInConfusion(creature: Creature, type: CombatActionType): boolean {
  if(GameState.GameKey !== GameEngineType.TSL) return false;
  if(type !== CombatActionType.ATTACK && type !== CombatActionType.ATTACK_USE_FEAT) return false;
  const state = getActiveSetStateType(creature);
  return state === GameEffectSetStateType.CONFUSED || state === GameEffectSetStateType.DROID_CONFUSED;
}

const ACTIVITY_STEALTH = 1;

/** Anything but using a harmless item gives the creature away. TSL has a few powers that don't either. */
function endsStealth(action: CombatRoundAction): boolean {
  if(action.actionType === CombatActionType.ITEM_CAST_SPELL){
    return (Number(action.spell?.hostilesetting) | 0) === 1;
  }
  if(GameState.GameKey !== GameEngineType.TSL) return true;
  return action.actionType !== CombatActionType.CAST_SPELL || !isStealthyPower(action.spell?.id ?? -1);
}

/**
 * ActionCombat class.
 *
 * Combat-dispatch action — dispatches scheduled CombatRound actions.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file ActionCombat.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ActionCombat extends Action {

  constructor( actionId: number = -1, groupId: number = -1 ){
    super(actionId, groupId);
    this.type = ActionType.ActionCombat;

    //PARAMS
    // 0 - int: clearRound (1 = initialize combat round, 0 = default)

  }
  
  /**
   * Updates the combat action state.
   * 
   * Processes the combat round and executes scheduled combat actions like attacks and spells.
   * Adds appropriate actions to the owner's action queue based on the combat action type.
   * 
   * @param delta - Time elapsed since last update in seconds
   * @returns ActionStatus indicating the current state of the combat action:
   * - FAILED if owner is not a creature
   * - COMPLETE if no combat round exists
   * - IN_PROGRESS if round is paused
   * - Status from processing scheduled actions
   */
  update(delta: number = 0): ActionStatus {
    if(!isCreature(this.owner)) return ActionStatus.FAILED;

    const combatRound = this.owner.combatRound;
    if(!combatRound) return ActionStatus.COMPLETE;

    const scheduledActionList = combatRound.scheduledActionList;

    // Round paused → stay in progress.
    if(combatRound.roundPaused) return ActionStatus.IN_PROGRESS;
    // Force-pushed creatures cannot act until they are back on their feet.
    if(isForcePushRecovering(this.owner)) return ActionStatus.IN_PROGRESS;
    // One round action per round: the next queued action waits for the round
    // to end. Nothing queued, or an action already begun this round → stay in
    // progress while the round runs; else complete.
    if(!scheduledActionList.length || combatRound.actionsBegun > 0){
      return combatRound.roundStarted ? ActionStatus.IN_PROGRESS : ActionStatus.COMPLETE;
    }
    const combatAction = scheduledActionList.shift();
    if(!combatAction){
      return ActionStatus.COMPLETE;
    }

    combatRound.action = combatAction;
    // A creature that can't be commanded lets the order go. TSL's confused ones still attack.
    if(!this.owner.getCommadable() && COMMANDED_ACTIONS.has(combatAction.actionType) && !attacksInConfusion(this.owner, combatAction.actionType)){
      combatRound.action = undefined;
      return scheduledActionList.length || combatRound.roundStarted ? ActionStatus.IN_PROGRESS : ActionStatus.COMPLETE;
    }
    // Nobody uses an item on a creature that has died in the meantime.
    if(combatAction.actionType === CombatActionType.ITEM_CAST_SPELL && isCreature(combatAction.target) && combatAction.target.isDead()){
      combatRound.action = undefined;
      return ActionStatus.IN_PROGRESS;
    }
    if(endsStealth(combatAction)) this.owner.setActivity(ACTIVITY_STEALTH, false, 0);

    const pauseMs = Math.max(0, combatAction.animationTime || CombatRound.ROUND_LENGTH);

    switch(combatAction.actionType){
      case CombatActionType.ATTACK:
      case CombatActionType.ATTACK_USE_FEAT: {
        const targetId = combatAction.target?.id;
        if(!targetId || targetId === GameObjectConstant.OBJECT_INVALID){
          // Unresolved scheduled target after mid-combat load — skip, do not throw.
          return scheduledActionList.length
            ? ActionStatus.IN_PROGRESS
            : (combatRound.roundStarted ? ActionStatus.IN_PROGRESS : ActionStatus.COMPLETE);
        }
        // Nothing breaks a door that can't be damaged, nor in TSL a container: each try counts as a failed opening.
        const struck = combatAction.target;
        if(struck.plot && (isDoor(struck) || (GameState.GameKey === GameEngineType.TSL && isPlaceable(struck)))){
          signalFailToOpen(this.owner, struck);
        }
        const attackAction = new GameState.ActionFactory.ActionPhysicalAttacks();
        attackAction.setParameter(0, ActionParameterType.INT, combatAction.resultsCalculated ? 1 : 0);
        attackAction.setParameter(1, ActionParameterType.DWORD, targetId);
        attackAction.setParameter(2, ActionParameterType.INT, combatAction.actionType);
        attackAction.setParameter(3, ActionParameterType.INT, combatAction.animation);
        attackAction.setParameter(4, ActionParameterType.INT, combatAction.animationTime);
        attackAction.setParameter(5, ActionParameterType.INT, combatAction.numAttacks);
        attackAction.setParameter(6, ActionParameterType.INT, combatAction.feat ? combatAction.feat.id : 0);
        attackAction.setParameter(7, ActionParameterType.INT, combatAction.resultsCalculated ? combatAction.attackAnimation : 0);
        attackAction.setParameter(8, ActionParameterType.INT, combatAction.resultsCalculated ? combatAction.attackResult : 4);
        attackAction.setParameter(9, ActionParameterType.INT, combatAction.resultsCalculated ? combatAction.attackDamage : 0);
        attackAction.isUserAction = combatAction.isUserAction;
        this.owner.combatService?.onAttackStarted();
        this.owner.actionQueue.unshift(attackAction);
        return ActionStatus.WAITING;
      }

      case CombatActionType.PAUSE:
        // case 3 — pause round for animationTime
        combatRound.pauseRound(this.owner, pauseMs);
        return ActionStatus.IN_PROGRESS;

      case CombatActionType.CAST_SPELL: {
        // Self-force / range-P spells bind to the caster before queueing
        // ActionCastSpell (look-at companion must not become MoveTo destination).
        const castTarget = resolveSpellCastTarget(
          combatAction.spell,
          combatAction.target as any,
          this.owner,
          { isUserAction: combatAction.isUserAction }
        );
        combatAction.target = castTarget;
        const spellAction = new GameState.ActionFactory.ActionCastSpell();
        spellAction.setParameter(0, ActionParameterType.INT, combatAction.spell ? combatAction.spell.id : 0);
        spellAction.setParameter(1, ActionParameterType.INT, combatAction.spellClassIndex);
        spellAction.setParameter(2, ActionParameterType.INT, combatAction.domainLevel);
        spellAction.setParameter(3, ActionParameterType.INT, 0);
        spellAction.setParameter(4, ActionParameterType.INT, 0);
        spellAction.setParameter(5, ActionParameterType.DWORD, castTarget?.id || GameObjectConstant.OBJECT_INVALID);
        spellAction.setParameter(6, ActionParameterType.FLOAT, castTarget?.position?.x || 0);
        spellAction.setParameter(7, ActionParameterType.FLOAT, castTarget?.position?.y || 0);
        spellAction.setParameter(8, ActionParameterType.FLOAT, castTarget?.position?.z || 0);
        spellAction.setParameter(9, ActionParameterType.INT, combatAction.projectilePath);
        spellAction.setParameter(10, ActionParameterType.INT, -1);
        spellAction.setParameter(11, ActionParameterType.INT, combatAction.overrideSpell ? combatAction.overrideSpell.id : -1);
        spellAction.isUserAction = combatAction.isUserAction;
        this.owner.actionQueue.unshift(spellAction);
        return ActionStatus.WAITING;
      }

      case CombatActionType.ITEM_CAST_SPELL: {
        // Item cast: a spell not marked as hostile loses a target other than
        // the caster but keeps its position. TSL only does so for hostile
        // items, and lets grenades and rockets keep their target.
        // Compare by id so a stamped self-target cannot be treated as "other".
        const rawTarget = combatAction.target;
        const ownerId = this.owner?.id;
        const forceHostile = parseForceMenuIndex(combatAction.spell?.forcehostile);
        const isSelfTarget =
          !!rawTarget &&
          (rawTarget === this.owner || (!!ownerId && rawTarget.id === ownerId));
        let itemTargetId = rawTarget?.id || GameObjectConstant.OBJECT_INVALID;
        let posSource = rawTarget;
        const keepsTarget = GameState.GameKey === GameEngineType.TSL && (
          !(Number(combatAction.spell?.hostilesetting) | 0) ||
          isThrownOrLaunchedItemType(combatAction.item?.baseItem?.itemType)
        );
        const spot = combatAction.targetPosition;
        if(rawTarget && !isSelfTarget && (spot || (forceHostile < 1 && !keepsTarget))){
          itemTargetId = GameObjectConstant.OBJECT_INVALID;
          combatAction.target = undefined;
          // Keep rawTarget position for approach / grenade impact location.
        }else if(isSelfTarget){
          // Personal menu stamp — always resolve to the caster object id.
          itemTargetId = ownerId || GameObjectConstant.OBJECT_INVALID;
          combatAction.target = this.owner;
          posSource = this.owner;
        }

        const itemSpellAction = new GameState.ActionFactory.ActionItemCastSpell();
        itemSpellAction.setParameter(0, ActionParameterType.DWORD, itemTargetId);
        itemSpellAction.setParameter(1, ActionParameterType.DWORD, posSource?.area?.id || this.owner?.area?.id || GameObjectConstant.OBJECT_INVALID);
        itemSpellAction.setParameter(2, ActionParameterType.FLOAT, (spot ?? posSource?.position)?.x || 0);
        itemSpellAction.setParameter(3, ActionParameterType.FLOAT, (spot ?? posSource?.position)?.y || 0);
        itemSpellAction.setParameter(4, ActionParameterType.FLOAT, (spot ?? posSource?.position)?.z || 0);
        itemSpellAction.setParameter(5, ActionParameterType.INT, combatAction.spell ? combatAction.spell.id : 0);
        itemSpellAction.setParameter(6, ActionParameterType.INT, combatAction.domainLevel);
        itemSpellAction.setParameter(7, ActionParameterType.FLOAT, 1.0);
        itemSpellAction.setParameter(8, ActionParameterType.INT, combatAction.projectilePath);
        itemSpellAction.setParameter(9, ActionParameterType.INT, -1);
        itemSpellAction.setParameter(10, ActionParameterType.DWORD, combatAction.item?.id || GameObjectConstant.OBJECT_INVALID);
        itemSpellAction.setParameter(11, ActionParameterType.STRING, '');
        itemSpellAction.setParameter(12, ActionParameterType.INT, combatAction.activePropertyIndex ?? 0);
        itemSpellAction.isUserAction = combatAction.isUserAction;
        this.owner.actionQueue.unshift(itemSpellAction);
        return ActionStatus.WAITING;
      }

      case CombatActionType.ITEM_EQUIP: {
        // Equip: pause then run equip action.
        combatRound.pauseRound(this.owner, pauseMs);
        const equipAction = new GameState.ActionFactory.ActionEquipItem();
        equipAction.setParameter(0, ActionParameterType.DWORD, combatAction.item);
        equipAction.setParameter(1, ActionParameterType.INT, combatAction.inventorySlot || 0);
        equipAction.setParameter(2, ActionParameterType.INT, combatAction.equipInstant ? 1 : 0);
        equipAction.isUserAction = combatAction.isUserAction;
        this.owner.actionQueue.unshift(equipAction);
        return ActionStatus.IN_PROGRESS;
      }

      case CombatActionType.ITEM_UNEQUIP: {
        // Unequip: pause then run unequip action.
        combatRound.pauseRound(this.owner, pauseMs);
        const unequipAction = new GameState.ActionFactory.ActionUnequipItem();
        unequipAction.setParameter(0, ActionParameterType.DWORD, combatAction.item);
        unequipAction.setParameter(1, ActionParameterType.DWORD, GameObjectConstant.OBJECT_INVALID);
        unequipAction.setParameter(2, ActionParameterType.INT, combatAction.equipInstant ? 1 : 0);
        unequipAction.isUserAction = combatAction.isUserAction;
        this.owner.actionQueue.unshift(unequipAction);
        return ActionStatus.IN_PROGRESS;
      }

      case CombatActionType.SWITCH_WEAPONS: {
        // Changing over takes no time from the round.
        const switchAction = new GameState.ActionFactory.ActionSwitchWeapons();
        switchAction.isUserAction = combatAction.isUserAction;
        this.owner.actionQueue.unshift(switchAction);
        return ActionStatus.IN_PROGRESS;
      }

      case CombatActionType.ATTACK_CUTSCENE_MOVE: {
        // Cutscene move: MoveToPoint/Object then continue combat.
        const moveTarget = combatAction.target;
        const pos = combatAction.moveToPosition;
        const run = combatAction.shouldRun ? 1 : 0;
        const areaId = this.owner.area?.id ?? GameObjectConstant.OBJECT_INVALID;

        if(moveTarget && isGameObject(moveTarget)){
          const actionMove = new GameState.ActionFactory.ActionMoveToPoint(undefined, this.groupId);
          actionMove.setParameter(0, ActionParameterType.FLOAT, moveTarget.position.x);
          actionMove.setParameter(1, ActionParameterType.FLOAT, moveTarget.position.y);
          actionMove.setParameter(2, ActionParameterType.FLOAT, moveTarget.position.z);
          actionMove.setParameter(3, ActionParameterType.DWORD, moveTarget.area?.id ?? areaId);
          actionMove.setParameter(4, ActionParameterType.DWORD, moveTarget.id);
          actionMove.setParameter(5, ActionParameterType.INT, run);
          actionMove.setParameter(6, ActionParameterType.FLOAT, 0.2);
          actionMove.setParameter(7, ActionParameterType.INT, 0);
          actionMove.setParameter(8, ActionParameterType.FLOAT, 30.0);
          this.owner.actionQueue.unshift(actionMove);
        }else if(pos){
          const actionMove = new GameState.ActionFactory.ActionMoveToPoint(undefined, this.groupId);
          actionMove.setParameter(0, ActionParameterType.FLOAT, pos.x);
          actionMove.setParameter(1, ActionParameterType.FLOAT, pos.y);
          actionMove.setParameter(2, ActionParameterType.FLOAT, pos.z);
          actionMove.setParameter(3, ActionParameterType.DWORD, areaId);
          actionMove.setParameter(4, ActionParameterType.DWORD, GameObjectConstant.OBJECT_INVALID);
          actionMove.setParameter(5, ActionParameterType.INT, run);
          actionMove.setParameter(6, ActionParameterType.FLOAT, 0.2);
          actionMove.setParameter(7, ActionParameterType.INT, 0);
          actionMove.setParameter(8, ActionParameterType.FLOAT, 30.0);
          this.owner.actionQueue.unshift(actionMove);
        }
        return ActionStatus.WAITING;
      }
    }

    return ActionStatus.WAITING;
  }

}
