import type { Creature } from "@engine/module/creature/Creature";
import type { GameObject } from "@engine/module/game-object/GameObject";
import type { Vector3 } from "@math";

import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { SkillType } from "@core/enums/nwscript/SkillType";
import { GameState } from "@engine/runtime/GameState";
import { isCreature } from "@engine/module/guards/isCreature";
import { isDoor } from "@engine/module/guards/isDoor";
import { isPlaceable } from "@engine/module/guards/isPlaceable";

/**
 * DesiredAttackRange
 * MaxAttackRange.
 *
 * Melee engage does NOT use PrefAttackDist / appearance PREFATCKDIST —
 * those are loaded but unused on the K1 physical-attack path.
 * Engaged (choreographed melee weapons) uses creperspace, or 1.4 in TSL;
 * otherwise hitradius.
 */

const isTSL = () => GameState.GameKey === GameEngineType.TSL;

/** TSL: duelists stand this far apart, whatever their size. */
const TSL_ENGAGED_RANGE = 1.4;

function asCreature(obj: GameObject | undefined): Creature | undefined {
  if(!obj || !isCreature(obj)){
    return undefined;
  }
  return obj as Creature;
}

/** appearance.hitradius — DesiredAttackRange (unengaged creature targets). */
export function getHitRadius(obj: GameObject | undefined): number {
  const creature = asCreature(obj);
  if(creature){
    return creature.getAppearance()?.hitradius ?? 0.25;
  }
  return 0.25;
}

/** appearance.creperspace — creature-creature use / engaged attack spacing. */
export function getCreaturePersonalSpace(obj: GameObject | undefined): number {
  const creature = asCreature(obj);
  if(creature){
    return creature.getAppearance()?.creperspace ?? 0.6;
  }
  return 0.4;
}

/** appearance.perspace — pathfind personal_space (walkmesh / step tolerance). */
export function getPathPersonalSpace(obj: GameObject | undefined): number {
  const creature = asCreature(obj);
  if(creature){
    // Narrow-corridor escape override (doorway jam recovery).
    if(
      typeof creature.pathFindDrivePersonalSpace === "number" &&
      creature.pathFindDrivePersonalSpace >= 0
    ){
      return creature.pathFindDrivePersonalSpace;
    }
    return creature.getAppearance()?.perspace ?? 0.6;
  }
  return 0.35;
}

/**
 * DesiredAttackRange(targetId, engaged).
 * @param engaged ResolveChoreographedState (melee weapon pair), not ResolveEngagedState
 */
export function desiredAttackRange(
  attacker: Creature,
  target: GameObject,
  engaged: boolean = false
): number {
  const targetCreature = asCreature(target);
  if(targetCreature){
    if(engaged){
      if(isTSL()) return TSL_ENGAGED_RANGE;
      return getCreaturePersonalSpace(attacker) + getCreaturePersonalSpace(targetCreature) + 0.7;
    }
    return getHitRadius(attacker) + getHitRadius(targetCreature) + 1.6;
  }

  // Doors and placeables are measured to their use point.
  if(isDoor(target)){
    return getPathPersonalSpace(attacker) * 2;
  }
  if(isPlaceable(target)){
    return getPathPersonalSpace(attacker) + 0.75 + (target.isCorpse ? 5.0 : 0);
  }

  return 1.5;
}

/**
 * MaxAttackRange(targetId, engaged, findNearestEnemyOverride).
 * Melee: Desired + 0.5 (TSL duelists 0.1), also when looking for the next enemy.
 * Ranged: 20 when looking for the next enemy, else baseitems.MaxAttackRange,
 * else 30; in TSL Awareness adds a metre a rank.
 */
export function maxAttackRange(
  attacker: Creature,
  target: GameObject,
  engaged: boolean = false,
  findNearestEnemyOverride: boolean = false
): number {
  const weapon = attacker.equipment?.RIGHTHAND;
  const ranged = !!weapon?.isRangedWeapon?.();

  if(!weapon || !ranged){
    const slack = engaged && isTSL() && isCreature(target) ? 0.1 : 0.5;
    return desiredAttackRange(attacker, target, engaged) + slack;
  }

  if(findNearestEnemyOverride){
    return 20.0;
  }

  const max = weapon.getBaseItem?.()?.maxAttackRange ?? 0;
  // : use MaxAttackRange when non-zero; else 30
  const range = typeof max === 'number' && max > 0 ? max : 30.0;
  const awareness = isTSL() ? (attacker.getSkillLevel?.(SkillType.AWARENESS) ?? 0) : 0;
  return range + Math.max(0, awareness);
}

/** Move-to arrive range while closing for a physical attack (ranged → max, melee → desired). */
export function getAttackMoveArriveRange(
  attacker: Creature,
  target: GameObject,
  engaged: boolean = false
): number {
  if(attacker.isRangedEquipped?.()){
    return maxAttackRange(attacker, target, engaged);
  }
  return desiredAttackRange(attacker, target, engaged);
}

/**
 * MaxCleaveRange = MaxAttackRange(..., findNearestEnemyOverride) + 2.
 * Used by QueueAttackActions / GetNearestEnemy search radius.
 */
export function maxCleaveRange(
  attacker: Creature,
  referenceTarget?: GameObject,
  engaged: boolean = false
): number {
  const target = referenceTarget ?? attacker;
  return maxAttackRange(attacker, target, engaged, true) + 2.0;
}

/**
 * visual LOS / hasVisualLos from physical-attack action / GetIsInUseRange:
 * eye height +1.5, no perception clamp; maxDistance typically MaxAttackRange.
 * toPosition aims the ray at a door/placeable use point instead of its origin.
 */
export function hasCombatLineOfSight(
  attacker: Creature,
  target: GameObject,
  maxDistance?: number,
  toPosition?: Vector3
): boolean {
  if(!attacker || !target){
    return false;
  }
  const max = typeof maxDistance === 'number'
    ? maxDistance
    : maxAttackRange(attacker, target, !!(attacker as any).combatRound?.engaged);
  return attacker.hasLineOfSight(target, max, {
    ignorePerceptionRange: true,
    eyeHeight: 1.5,
    ignoreObject: target,
    ...(toPosition ? { toPosition } : {}),
  });
}
