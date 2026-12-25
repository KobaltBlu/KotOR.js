import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { SkillType } from "@core/enums/nwscript/SkillType";
import { SSFType } from "@core/enums/resource/SSFType";
import { ModuleItemProperty } from "@core/enums/module/ModuleItemProperty";
import { DiceType } from "@core/enums/combat/DiceType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { Dice } from "@core/utility/Dice";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { Door } from "@engine/module/door/Door";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Item } from "@engine/module/Item";
import type { Placeable } from "@engine/module/Placeable";
import { isDoor } from "@engine/module/guards/isDoor";

/**
 * Picking locks on doors and placeables.
 *
 * @file lockPicking.ts
 */

/** Skill name shown with the roll. */
const TLK_SECURITY_SKILL = 0x149;
/** Out of combat there is time to do it right: the best roll. */
const TAKE_TWENTY = 20;
/** Roll results shown in the message log. */
const ROLL_SUCCEEDED = 1;
const ROLL_FAILED = 0;
const ROLL_AUTO_FAILED = 3;

/** OpenLockDiff value meaning "use OpenLockDC as it is". */
const LOCK_DIFFICULTY_CUSTOM = 4;
const LOCK_DIFFICULTY_VERY_HARD = 3;
/** DC of every other preset before its modifier. */
const PRESET_LOCK_DC = 21;

/** In TSL people mostly pick locks without a word. */
const TSL_REMARK_CHANCE = 0.2;

type LockedObject = Door | Placeable;

function isTSL(): boolean {
  return GameState.GameKey === GameEngineType.TSL;
}

/**
 * The DC a lock is picked against, and the one scripts are told.
 * K1: the lock's own number.
 * TSL: moved by the difficulty setting. A custom lock uses its own number, the
 * others a flat 21 plus their modifier, and the hardest preset also grows with
 * the level the player had when the lock was first seen.
 */
export function getOpenLockDC(target: LockedObject): number {
  const own = (target.openLockDC | 0) & 0xff;
  if(!isTSL()) return own;
  const setting = GameState.SWRuleSet?.currentDifficulty ?? 1;
  const shift = setting === 0 ? -5 : setting === 2 ? 5 : 0;
  const preset = target.openLockDiff | 0;
  if(preset === LOCK_DIFFICULTY_CUSTOM){
    return Math.max(0, own + shift) & 0xff;
  }
  const scaled = preset === LOCK_DIFFICULTY_VERY_HARD ? (target.pcLevelAtSpawn | 0) + 7 : 0;
  return (PRESET_LOCK_DC + shift + scaled + (target.openLockDiffMod | 0)) & 0xff;
}

/**
 * TSL locks remember the player's level from the first time they are active,
 * so a lock seen at level 5 stays a level 5 lock.
 */
export function rememberPlayerLevel(target: LockedObject): void {
  if(!isTSL() || target.pcLevelAtSpawn || target.isDead?.()) return;
  target.pcLevelAtSpawn = (GameState.GlobalVariableManager?.GetGlobalNumber?.('G_PC_LEVEL') | 0) & 0xff;
}

/** What a security spike or tunneler adds to the roll. */
export function getLockToolBonus(tool: Item | undefined): number {
  const property = tool?.properties?.find((p) => p.is(ModuleItemProperty.ThievesTools) && p.isUseable());
  return property ? property.costValue | 0 : 0;
}

/** One tool, or one of its charges, goes with each roll. */
function useUpTool(picker: Creature, tool: Item | undefined): void {
  if(!tool || GameState.infiniteUses) return;
  if(tool.charges > 1){
    tool.charges -= 1;
  }else{
    picker.removeItem(tool, 1);
  }
}

/** TSL: a party member who picks a lock earns the party experience. */
function awardLockExperience(picker: Creature, dc: number): void {
  if(!isTSL() || !GameState.PartyManager.party.includes(picker)) return;
  const player = GameState.PartyManager.Player ?? picker;
  const level = player.getTotalClassLevel() | 0;
  GameState.PartyManager.GiveXP(level * (dc < level + 20 ? 5 : 10));
}

/** K1 characters always comment on a lock; in TSL only a failure is sure to be. */
export function remarkOnLock(picker: Creature, line: SSFType): void {
  if(isTSL() && line !== SSFType.UNLOCK_FAIL && Math.random() >= TSL_REMARK_CHANCE) return;
  picker.playSoundSet(line);
}

/**
 * One try at a lock: 20 out of combat or a d20 in combat, plus the Security
 * rank and the tool's bonus, against the lock's DC. A picked door swings open;
 * a container opens only for the player or the party leader. A failed try
 * leaves the lock and the object alone.
 * @returns true when the lock gave
 */
export function pickLock(picker: Creature, target: LockedObject, tool?: Item): boolean {
  const inCombat = !!picker.combatData?.combatState;
  const roll = inCombat ? Dice.roll(1, DiceType.d20) : TAKE_TWENTY;
  const rank = (picker.getSkillRank(SkillType.SECURITY) | 0) + getLockToolBonus(tool);
  const dc = Math.max(1, getOpenLockDC(target));
  const picked = roll + rank >= dc;

  if(picked){
    target.unlock(picker);
    if(isDoor(target)){
      target.openDoor(picker);
    }else if(picker.isPC || picker === GameState.PartyManager.party[0]){
      (target as Placeable).use(picker);
    }
    awardLockExperience(picker, dc);
  }
  remarkOnLock(picker, picked ? SSFType.UNLOCK_SUCCESS : SSFType.UNLOCK_FAIL);

  GameState.FeedbackMessageManager?.BroadcastSkillData?.({
    skillBroadcastId: TLK_SECURITY_SKILL,
    roll, rank, dc,
    autoFlag: inCombat ? 0 : 1,
    result: picked ? ROLL_SUCCEEDED : inCombat ? ROLL_FAILED : ROLL_AUTO_FAILED,
  });
  useUpTool(picker, tool);
  return picked;
}

/**
 * Script order to unlock something: the caller walks over, picks the lock and
 * then opens it, ahead of anything it was already going to do.
 */
export function queueUnlockThenOpen(caller: GameObject, target: LockedObject): void {
  const open = isDoor(target)
    ? new GameState.ActionFactory.ActionOpenDoor()
    : new GameState.ActionFactory.ActionUseObject();
  open.setParameter(0, ActionParameterType.DWORD, target);
  caller.actionQueue.addFront(open);
  const unlock = new GameState.ActionFactory.ActionUnlockObject();
  unlock.setParameter(0, ActionParameterType.DWORD, target);
  caller.actionQueue.addFront(unlock);
}
