import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { TalentFeat, TalentSpell } from "@engine/talents";
import { ICombatAction } from "@engine/interface/combat/ICombatAction";
import { AttackResult } from "@core/enums/combat/AttackResult";
import { ActionType } from "@core/enums/actions/ActionType";
import { WeaponType } from "@core/enums/combat/WeaponType";

import { isCreature } from "@engine/module/guards/isCreature";

/**
 * CombatData class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file CombatData.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CombatData {
  object: GameObject;
  
  lastAttemptedAttackTarget: GameObject;
  lastAttackTarget: GameObject;
  lastSpellTarget: GameObject;
  lastAttemptedSpellTarget: GameObject;
  lastSpellAttacker: GameObject;
  lastAttackAction: ActionType;

  lastCombatFeatUsed: TalentFeat;
  lastForcePowerUsed: TalentSpell;
  lastAttackResult: AttackResult;
  combatQueue: ICombatAction[] = [];
  combatAction: ICombatAction;
  lastAttackObject: GameObject;
  lastForcePowerSuccess: boolean;
  initiative: number;
  lastDamager: GameObject;
  lastAttacker: GameObject;
  /**
   * module object.last_hostile_actor_id — set by assign hostile actor on
   * attacked / damage / harmful spell-at. Used by get hostile actor (not
   * lastAttackTarget).
   */
  lastHostileActor: GameObject;
  /** Last weapon used in an attack (GetLastWeaponUsed). */
  lastWeaponUsed: GameObject;
  /** Raw combat-feat id from last attack; GetLastAttackType maps Flurry/Rapid Shot. */
  lastAttackType: number = 0;
  /** Raw CombatMode from last attack; GetLastAttackMode maps to COMBAT_MODE_*. */
  lastAttackMode: number = 0;
  /** Last associate command issued (GetLastAssociateCommand). */
  lastAssociateCommand: number = 0;
  /**
   * Last damage amounts by DAMAGE_TYPE bit index 0..14
   * (GetDamageDealtByType / GetTotalDamageDealt).
   */
  lastDamageAmounts: number[] = new Array(15).fill(0);

  //combat
  combatActionTimer: number;
  combatState: boolean;

  constructor(object: GameObject){
    this.object = object;
  }

  initialize(){
    this.lastAttackObject = undefined;
    this.lastAttackAction = ActionType.ActionInvalid;
    this.lastForcePowerUsed = undefined;
    this.lastForcePowerSuccess = false;
  }

  /**
   * Explicit combat-target teardown (SetCombatState(0) / cancelCombat).
   */
  reset(){
    this.initialize();
    this.forgetAttackTargets();
    this.forgetSpellTargets();
  }

  forgetAttackTargets(){
    this.lastAttemptedAttackTarget = undefined;
    this.lastAttackTarget = undefined;
  }

  forgetSpellTargets(){
    this.lastSpellTarget = undefined;
    this.lastAttemptedSpellTarget = undefined;
  }

  /**
   * An order was thrown away before it finished. Dropping an attack or a power
   * forgets who it was meant for; an attack still waiting in the round's
   * schedule is not an order yet and leaves the targets alone.
   */
  onOrderCleared(type: ActionType){
    switch(type){
      case ActionType.ActionPhysicalAttacks:
        this.forgetAttackTargets();
      break;
      case ActionType.ActionCastSpell:
      case ActionType.ActionItemCastSpell:
        this.forgetSpellTargets();
      break;
    }
  }

  clearTarget(target: GameObject){
    this.lastAttackTarget = undefined;
    this.object.combatRound.clearActionsByTarget(target);
  }

  /**
   * AddAttackActions / AddAttackAction / queue cutscene attack —
   * sticky attempted target: set only when currently INVALID (unset).
   */
  setAttemptedAttackTargetIfInvalid(target: GameObject): void {
    if(!target) return;
    if(!this.lastAttemptedAttackTarget){
      this.lastAttemptedAttackTarget = target;
    }
  }

  /**
   * Player attack input: after the attack is queued, a target other than the
   * current attack target becomes the attempted target. This is what lets the
   * party leader break away from a duel partner when ordered onto a new enemy.
   */
  setAttemptedAttackTargetFromPlayerInput(target: GameObject): void {
    if(!target) return;
    if(this.lastAttackTarget !== target){
      this.lastAttemptedAttackTarget = target;
    }
  }

  getEquippedWeaponType(){
    if(isCreature(this.object)){
      const owner: Creature = this.object as any;
      let lWeapon = owner.equipment.LEFTHAND;
      let rWeapon = owner.equipment.RIGHTHAND;
      let claw1 = owner.equipment.CLAW1;
      let claw2 = owner.equipment.CLAW2;
      let claw3 = owner.equipment.CLAW3;

      if(rWeapon){
        return (rWeapon.getWeaponType());
      }

      if(lWeapon){
        return (lWeapon.getWeaponType());
      }

      if(claw1){
        return (claw1.getWeaponType());
      }

      if(claw2){
        return (claw2.getWeaponType());
      }

      if(claw3){
        return (claw3.getWeaponType());
      }
    }

    return WeaponType.INVALID;
  }

}