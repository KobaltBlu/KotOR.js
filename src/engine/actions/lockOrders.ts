import { SkillType } from "@core/enums/nwscript/SkillType";
import { sendFeedbackTo } from "@engine/combat/combatLog";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isCreature } from "@engine/module/guards/isCreature";

/** "You cannot use this skill." */
const FEEDBACK_NO_SKILL = 0x00;

/**
 * Whether an order to work a lock is refused: a creature needs a usable
 * Security skill, and is only told so when unlocking. Doors and containers
 * lock and unlock themselves without it.
 */
export function refusesLockOrder(worker: GameObject, unlocking: boolean): boolean {
  if(!isCreature(worker) || worker.getCanUseSkill(SkillType.SECURITY)) return false;
  if(unlocking) sendFeedbackTo(worker, FEEDBACK_NO_SKILL);
  return true;
}
