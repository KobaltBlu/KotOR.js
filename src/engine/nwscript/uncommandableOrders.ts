import type { GameObject } from "@engine/module/game-object/GameObject";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";

/**
 * Script commands that do nothing when the caller can't be commanded. Moving
 * to a location, using a feat, attacking and following an object are not on
 * the list: both games still accept those.
 */
const REFUSED_ORDERS: ReadonlySet<string> = new Set([
  'ActionRandomWalk',
  'ActionMoveToObject',
  'ActionForceMoveToObject',
  'ActionMoveAwayFromObject',
  'ActionMoveAwayFromLocation',
  'ActionJumpToObject',
  'ActionJumpToLocation',
  'JumpToObject',
  'JumpToLocation',
  'ActionEquipItem',
  'ActionUnequipItem',
  'ActionEquipMostDamagingMelee',
  'ActionEquipMostDamagingRanged',
  'ActionEquipMostEffectiveArmor',
  'ActionPickUpItem',
  'ActionPutDownItem',
  'ActionGiveItem',
  'ActionTakeItem',
  'ActionSpeakString',
  'ActionSpeakStringByStrRef',
  'ActionPlayAnimation',
  'PlayAnimation',
  'PlaySound',
  'ActionOpenDoor',
  'ActionCloseDoor',
  'ActionLockObject',
  'ActionUnlockObject',
  'ActionInteractObject',
  'ActionCastSpellAtObject',
  'ActionCastSpellAtLocation',
  'ActionCastFakeSpellAtObject',
  'ActionCastFakeSpellAtLocation',
  'ActionUseSkill',
  'ActionUseTalentOnObject',
  'ActionUseTalentAtLocation',
  'ActionStartConversation',
  'ActionResumeConversation',
  'ActionDoCommand',
  'ActionWait',
  'ActionFollowLeader',
  'ActionFollowOwner',
  'ActionSwitchWeapons',
]);

/** Whether the caller refuses this command because it can't be commanded. */
export function refusesOrder(caller: GameObject | undefined, command: string, args: any[] = []): boolean {
  if(typeof caller?.getCommadable !== 'function' || caller.getCommadable()) return false;
  if(command === 'ActionPauseConversation') return GameState.GameKey === GameEngineType.TSL;
  if(!REFUSED_ORDERS.has(command)) return false;
  // An endless animation is set at once rather than queued, so it goes through.
  if((command === 'PlayAnimation' || command === 'ActionPlayAnimation') && args[2] < 0) return false;
  return true;
}
