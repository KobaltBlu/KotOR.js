import { GameEngineType } from "@core/enums/engine";
import { FEAT_MASTER_TOUGHNESS, FEAT_TOUGHNESS, FEAT_WAR_VETERAN } from "@engine/rules/hitPointBonus";

/** feat.2da row that adds 40 to maximum Force points. */
export const FEAT_FORCE_POINT_BONUS = 116;

/** What one character level is worth before attributes and feats. */
export interface LevelDice {
  hitDie: number;
  forceDie: number;
}

interface ClassLike {
  id: number;
  level: number;
  hitdie?: number;
  forcedie?: number;
}

interface LevelRecordLike {
  classId: number;
  hpChange: number;
  fpChange: number;
}

/**
 * Hit die and Force die of every level the player has. They come from the
 * level history in the save; a level the history lacks (saves written before
 * it was kept in full) uses the dice of its class.
 */
export function playerLevelDice(classes: ClassLike[], levelStats: LevelRecordLike[]): LevelDice[] {
  const dice: LevelDice[] = [];
  for(const cls of classes || []){
    const level = Math.max(0, cls?.level | 0);
    const records = (levelStats || []).filter((record) => (record.classId | 0) === (cls.id | 0));
    for(let i = 0; i < level; i++){
      const record = records[i];
      dice.push({
        hitDie: (record ? record.hpChange : cls.hitdie) | 0,
        forceDie: (record ? record.fpChange : cls.forcedie) | 0,
      });
    }
  }
  return dice;
}

/**
 * Maximum vitality of the player's own character: each level gives its hit
 * die plus the Constitution modifier, at least 1, plus Toughness (1) or
 * Master Toughness (2). TSL's War Veteran adds 25 once.
 */
export function playerMaxHitPoints(
  dice: LevelDice[],
  constitution: number,
  hasFeat: (featId: number) => boolean,
  gameKey: GameEngineType,
): number {
  const conMod = Math.floor(((constitution | 0) - 10) / 2);
  const featBonus = hasFeat(FEAT_MASTER_TOUGHNESS) ? 2 : hasFeat(FEAT_TOUGHNESS) ? 1 : 0;
  let max = 0;
  for(const level of dice){
    max += Math.max(1, level.hitDie + conMod) + featBonus;
  }
  if(gameKey === GameEngineType.TSL && hasFeat(FEAT_WAR_VETERAN)) max += 25;
  return max;
}

/**
 * Maximum Force points of the player's own character: each level with a
 * Force die gives that die plus the ability bonus, at least 1. `bonus` is
 * whatever is added once on top (feats, TSL bonus Force points).
 */
export function playerMaxForcePoints(dice: LevelDice[], abilityBonus: number, bonus: number): number {
  let max = 0;
  for(const level of dice){
    if(level.forceDie > 0) max += Math.max(1, level.forceDie + abilityBonus);
  }
  return Math.max(0, max + bonus);
}
