import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { SkillType } from "@core/enums/nwscript/SkillType";
import { SSFType } from "@core/enums/resource/SSFType";
import { ModuleItemProperty } from "@core/enums/module/ModuleItemProperty";
import { DiceType } from "@core/enums/combat/DiceType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { Dice } from "@core/utility/Dice";
import { SkillCheckName, SkillCheckResult } from "@engine/enums/engine/SkillCheck";
import { GameState } from "@engine/runtime/GameState";
import type { Creature } from "@engine/module/creature/Creature";
import type { Door } from "@engine/module/door/Door";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Item } from "@engine/module/Item";
import type { Placeable } from "@engine/module/Placeable";
import { isDoor } from "@engine/module/guards/isDoor";
import { ModulePlaceableObjectSound } from "@core/enums/module/ModulePlaceableObjectSound";
import { SignalEventType } from "@core/enums/events/SignalEventType";

/**
 * Picking locks on doors and placeables.
 *
 * @file lockPicking.ts
 */

/** Out of combat there is time to do it right: the best roll. */
const TAKE_TWENTY = 20;
/** From this DC on a lock can only be opened some other way. */
const IMPOSSIBLE_LOCK_DC = 60;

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

/** Tell a lock that someone could not get past it. */
export function signalFailToOpen(user: GameObject, target: GameObject): void {
  const event = new GameState.GameEventFactory.EventSignalEvent();
  event.setCaller(user);
  event.setObject(target);
  event.setDay(GameState.module.timeManager.pauseDay);
  event.setTime(GameState.module.timeManager.pauseTime);
  event.eventType = SignalEventType.OnFailToOpen;
  GameState.module.addEvent(event);
}

/** The player tried something the lock stops: its rattle, a line in the log and "Locked" in place of its name. */
export function reportLocked(user: GameObject | undefined, target: LockedObject): void {
  if(!user || user !== GameState.PartyManager.getCurrentPlayer()) return;
  target.playObjectSound(ModulePlaceableObjectSound.LOCKED);
  GameState.FeedbackMessageManager?.SendLockedMessage?.(target);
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

/** Tells the player how a try at a lock went. A `dc` of 0 is a lock only its key opens. */
export function reportLockCheck(
  picker: Creature,
  check: { roll: number; rank: number; dc: number },
  target?: LockedObject
): void {
  const inCombat = !!picker.combatData?.combatState;
  let result = SkillCheckResult.SUCCESS;
  if(!check.dc) result = SkillCheckResult.IMPOSSIBLE;
  else if(check.roll + check.rank < check.dc){
    if(inCombat) result = SkillCheckResult.FAILURE;
    else result = target && check.dc >= IMPOSSIBLE_LOCK_DC ? SkillCheckResult.IMPOSSIBLE : SkillCheckResult.SKILL_TOO_LOW;
  }
  GameState.FeedbackMessageManager?.BroadcastSkillData?.({
    creature: picker, target,
    skillBroadcastId: SkillCheckName.SECURITY,
    ...check,
    autoFlag: check.dc && !inCombat ? 1 : 0,
    result,
  });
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

  reportLockCheck(picker, { roll, rank, dc }, target);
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
