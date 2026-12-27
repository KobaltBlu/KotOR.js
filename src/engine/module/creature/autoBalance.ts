import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import type { Creature } from '@engine/module/creature/Creature';

/**
 * TSL scales creatures to the player: a creature with a MultiplierSet (a row
 * of autobalance.2da) that is not in the party gets stronger with the player
 * level recorded when it spawned. K1 has no such rule.
 */

/** Global holding the player character's level. */
export const PLAYER_LEVEL_GLOBAL = 'G_PC_LEVEL';
/** Global holding the player character's alignment. */
export const PLAYER_ALIGNMENT_GLOBAL = 'G_PC_Align_Val';

type AutoBalanceColumn = 'vpmult' | 'tohitmult' | 'armormult' | 'damagemult' | 'savemult' | 'levelmult';

/** Levels are kept in a signed byte. */
const asLevel = (value: number): number => (value << 24) >> 24;

const isAutoBalanced = (creature: Creature): boolean =>
  GameState.GameKey === GameEngineType.TSL
  && (creature.multiplierSet | 0) !== 0
  && !creature.isPartyMember?.();

/**
 * Table values are single precision floats and results are cut off, not
 * rounded: 0.9 is stored a little low, so 10 levels at 0.9 give 8.
 */
function scaled(creature: Creature, column: AutoBalanceColumn, level: number): number {
  const row = GameState.TwoDAManager?.datatables?.get('autobalance')?.rows?.[creature.multiplierSet | 0];
  return Math.trunc(level * Math.fround(parseFloat(row?.[column]) || 0));
}

const spawnLevel = (creature: Creature): number => asLevel(creature.pcLevelAtSpawn | 0) || 1;

const playerLevel = (): number =>
  asLevel(GameState.GlobalVariableManager?.GetGlobalNumber(PLAYER_LEVEL_GLOBAL) | 0);

/** Added to the base attack bonus. */
export function autoBalanceAttackBonus(creature: Creature): number {
  return isAutoBalanced(creature) ? scaled(creature, 'tohitmult', spawnLevel(creature)) : 0;
}

/** Added to the defense. */
export function autoBalanceArmorBonus(creature: Creature): number {
  return isAutoBalanced(creature) ? scaled(creature, 'armormult', spawnLevel(creature)) : 0;
}

/** Added to each saving throw. */
export function autoBalanceSaveBonus(creature: Creature): number {
  return isAutoBalanced(creature) ? scaled(creature, 'savemult', spawnLevel(creature)) : 0;
}

/** Multiplies the damage dice (not the bonuses on top of them). */
export function autoBalanceDamageMultiplier(creature: Creature): number {
  return isAutoBalanced(creature) ? scaled(creature, 'damagemult', spawnLevel(creature) - 1) + 1 : 1;
}

/** The level a creature counts as, from the sum of its class levels. */
export function autoBalancedLevel(creature: Creature, classLevels: number): number {
  if(creature.isPC || !isAutoBalanced(creature)) return classLevels;
  const level = Math.max(1, asLevel(creature.pcLevelAtSpawn | 0) || playerLevel());
  const result = classLevels - 1 + scaled(creature, 'levelmult', level);
  return result < 0 ? 1 : result;
}

/**
 * Runs once, just before the spawn script: records the player level and
 * multiplies the base vitality, leaving the creature at full vitality.
 */
export function applyAutoBalance(creature: Creature): void {
  if(!isAutoBalanced(creature)) return;
  const level = playerLevel();
  creature.pcLevelAtSpawn = level;
  creature.hitPoints = (creature.hitPoints | 0) * (scaled(creature, 'vpmult', Math.max(1, level - 1) - 1) + 1);
  creature.setHP(creature.getMaxHP());
}

/**
 * Saves made before creatures were scaled hold them without a recorded player
 * level, which a scaled creature always has. Scale the living ones on load.
 */
export function repairUnscaledCreature(creature: Creature): void {
  if((creature.pcLevelAtSpawn | 0) !== 0 || playerLevel() < 1) return;
  if(!isAutoBalanced(creature) || creature.getHP() <= 0) return;
  applyAutoBalance(creature);
}

/** TSL starts every new game with the player at level 1 and neutral. */
export function seedNewGameGlobals(): void {
  if(GameState.GameKey !== GameEngineType.TSL) return;
  GameState.GlobalVariableManager.SetGlobalNumber(PLAYER_LEVEL_GLOBAL, 1);
  GameState.GlobalVariableManager.SetGlobalNumber(PLAYER_ALIGNMENT_GLOBAL, 50);
}
