import { CombatFeatType } from "@core/enums/combat/CombatFeatType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { NPCAIStyle } from "@core/enums/module/NPCAIStyle";
import type { Creature } from "@engine/module/creature/Creature";
import { GameState } from "@engine/runtime/GameState";

/**
 * Who may move for an attack, who may swing, and which feats work bare-handed.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file attackStance.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Fire-suppression turrets: they turn to a target but never shoot. */
const TURRET_THAT_NEVER_FIRES = 'g_turretbl002';

const isTSL = () => GameState.GameKey === GameEngineType.TSL;

/** TSL: a creature whose appearance has no run distance (a turret) never moves to attack. */
export function isFixedAttacker(creature: Creature): boolean {
  return isTSL() && (creature.getAppearance?.()?.rundist ?? 5.4) < 0.0001;
}

/** TSL: how far past the maximum range an attack still reaches. */
export function getAttackRangeMargin(): number {
  return isTSL() ? 0.1 : 0;
}

/** A fixed attacker swings only in range, and one kind of turret never does. */
export function canFixedAttackerSwing(creature: Creature, distance: number, maxRange: number): boolean {
  if(String(creature.getTag?.() ?? '').toLowerCase() === TURRET_THAT_NEVER_FIRES) return false;
  return distance < maxRange + getAttackRangeMargin();
}

/**
 * TSL: a companion set to Ranged or Stationary behaviour attacks from where it
 * stands, unless the player controls it.
 */
export function holdsAttackPosition(creature: Creature): boolean {
  if(!isTSL() || GameState.PartyManager?.party?.[0] === creature) return false;
  return creature.aiStyle === NPCAIStyle.PARTY_RANGED || creature.aiStyle === NPCAIStyle.PARTY_STATIONARY;
}

/**
 * A combat feat used without a main-hand weapon is a plain attack. TSL allows
 * Shield Breaker, and any feat for someone trained in complex unarmed fighting.
 */
export function canUseFeatInHand(creature: Creature, featId: number): boolean {
  if(creature.equipment?.RIGHTHAND) return true;
  if(!isTSL()) return false;
  return featId === CombatFeatType.SHIELD_BREAKER || !!creature.getHasFeat?.(CombatFeatType.COMPLEX_UNARMED_ANIMS);
}
