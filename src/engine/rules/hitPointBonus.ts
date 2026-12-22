import { GameEngineType } from "@core/enums/engine";

/** feat.2da rows that add vitality for every character level. */
export const FEAT_TOUGHNESS = 84;
export const FEAT_WOOKIEE_TOUGHNESS = 95;
export const FEAT_MASTER_TOUGHNESS = 124;
/** TSL only. */
export const FEAT_WAR_VETERAN = 206;
export const FEAT_WOOKIEE_TOUGHNESS_II = 224;
export const FEAT_WOOKIEE_TOUGHNESS_III = 225;

/**
 * Vitality a creature gets for each of its levels on top of its hit dice:
 * the Constitution modifier plus the toughness feats. Maximum vitality is
 * the hit dice plus this times the character level, so raising Constitution
 * or taking Toughness counts for every level already gained.
 */
export function perLevelHitPointBonus(
  constitution: number,
  hasFeat: (featId: number) => boolean,
  gameKey: GameEngineType,
): number {
  let bonus = Math.floor(((constitution | 0) - 10) / 2);

  if(hasFeat(FEAT_MASTER_TOUGHNESS)) bonus += 2;
  else if(hasFeat(FEAT_TOUGHNESS)) bonus += 1;

  if(gameKey === GameEngineType.TSL){
    if(hasFeat(FEAT_WAR_VETERAN)) bonus += 25;
    if(hasFeat(FEAT_WOOKIEE_TOUGHNESS_III)) bonus += 4;
    else if(hasFeat(FEAT_WOOKIEE_TOUGHNESS_II)) bonus += 3;
    else if(hasFeat(FEAT_WOOKIEE_TOUGHNESS)) bonus += 2;
  }else if(hasFeat(FEAT_WOOKIEE_TOUGHNESS)){
    bonus += 2;
  }

  return bonus;
}

/**
 * Maximum vitality of a creature spawned from its blueprint. Both games
 * ignore the blueprint's stored maximum and work it out from the base
 * vitality: base + level x (Constitution modifier + toughness feats). When
 * Constitution would drag that below one point per level, the creature gets
 * one point per level plus the feat bonus instead.
 */
export function blueprintMaxHitPoints(
  baseHitPoints: number,
  level: number,
  constitution: number,
  hasFeat: (featId: number) => boolean,
  gameKey: GameEngineType,
): number {
  const lvl = Math.max(0, level | 0);
  const conMod = Math.floor(((constitution | 0) - 10) / 2);
  const perLevel = perLevelHitPointBonus(constitution, hasFeat, gameKey);
  const base = baseHitPoints | 0;
  if(base + conMod * lvl < lvl){
    return lvl + lvl * (perLevel - conMod);
  }
  return base + perLevel * lvl;
}
