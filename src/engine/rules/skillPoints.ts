import { isGuestHero } from "@engine/multiplayer/hero/storyParty";
import { GameEngineType } from "@core/enums/engine";
import { SkillType } from "@core/enums/nwscript/SkillType";
import { CombatFeatType } from "@core/enums/combat/CombatFeatType";

/** Race id for droids (GetIcon race == 5). */
const RACE_DROID = 5;

/** TSL feats that make a skill a class skill whatever the class. */
const CLASS_SKILL_FEATS: Partial<Record<SkillType, CombatFeatType>> = {
  [SkillType.COMPUTER_USE]: CombatFeatType.CLASS_SKILL_COMPUTER_USE,
  [SkillType.DEMOLITIONS]: CombatFeatType.CLASS_SKILL_DEMOLITIONS,
  [SkillType.STEALTH]: CombatFeatType.CLASS_SKILL_STEALTH,
  [SkillType.AWARENESS]: CombatFeatType.CLASS_SKILL_AWARENESS,
  [SkillType.REPAIR]: CombatFeatType.CLASS_SKILL_REPAIR,
  [SkillType.SECURITY]: CombatFeatType.CLASS_SKILL_SECURITY,
  [SkillType.TREAT_INJURY]: CombatFeatType.CLASS_SKILL_TREAT_INJURY,
};

export interface SkillPointClass {
  skillpointbase: number | string;
  skillstable: string;
  level?: number;
}

export interface SkillPointTalent {
  rank: number;
  droidCanUse?: boolean;
  npcCanUse?: boolean;
  canAllClassesUse?: () => boolean;
  classData: Map<string, { isClassSkill: boolean; recommendedLevel?: number }>;
}

export interface SkillPointCreature {
  classes: SkillPointClass[];
  skills: SkillPointTalent[];
  race?: number;
  getRace?: () => number;
  getTotalClassLevel?: (subtractNegatives?: boolean) => number;
  getINT?: (calculateBonuses?: boolean) => number;
  int?: number;
  getTag?: () => string;
  getHasFeat?: (id: number) => boolean;
  /** The player's own character, who may take any skill. */
  isOwnPlayerCharacter?: () => boolean;
}

/** TLK: Class Skill */
export const STRREF_CLASS_SKILL = 0x9508;
/** TLK: Cross-Class Skill */
export const STRREF_CROSS_CLASS_SKILL = 0x9509;

export function getAbilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

/**
 * AddSkillPointsPerLevel — points gained for the
 * given total level (K1 and K2 formulas differ).
 */
export function computeSkillPointsGained(
  skillPointBase: number,
  intelligence: number,
  level: number,
  gameKey: GameEngineType
): number {
  const intMod = getAbilityModifier(intelligence | 0);
  const base = skillPointBase | 0;

  if(gameKey === GameEngineType.TSL){
    if(level === 1){
      const sum = intMod + base;
      return sum > 1 ? sum * 4 : 4;
    }
    const sum = intMod + base;
    return sum > 1 ? sum : 1;
  }

  // K1
  if(level === 1){
    const halfBase = base >> 1;
    const sum = intMod + halfBase;
    return sum > 1 ? sum * 4 : 4;
  }
  const sum = Math.floor((intMod + base) / 2);
  return sum > 1 ? sum : 1;
}

export function getCreatureSkillPointBase(creature: SkillPointCreature): number {
  const cls = creature.classes?.[creature.classes.length - 1] || creature.classes?.[0];
  if(!cls) return 0;
  return parseInt(String(cls.skillpointbase), 10) || 0;
}

export function getCreatureIntelligence(creature: SkillPointCreature): number {
  if(typeof creature.getINT === 'function'){
    return creature.getINT(false) | 0;
  }
  return (creature.int | 0);
}

export function getCreatureLevel(creature: SkillPointCreature): number {
  if(typeof creature.getTotalClassLevel === 'function'){
    const level = creature.getTotalClassLevel(false) | 0;
    return level > 0 ? level : 1;
  }
  let total = 0;
  for(let i = 0; i < (creature.classes?.length || 0); i++){
    total += (creature.classes[i].level | 0);
  }
  return total > 0 ? total : 1;
}

export function getSkillPointsForLevel(
  creature: SkillPointCreature,
  gameKey: GameEngineType,
  level: number = getCreatureLevel(creature)
): number {
  return computeSkillPointsGained(
    getCreatureSkillPointBase(creature),
    getCreatureIntelligence(creature),
    level,
    gameKey
  );
}

export function isClassSkill(creature: SkillPointCreature, skillId: number): boolean {
  const skill = creature.skills?.[skillId];
  if(!skill) return false;
  const feat = CLASS_SKILL_FEATS[skillId as SkillType];
  if(feat !== undefined && creature.getHasFeat?.(feat)) return true;
  for(let i = 0; i < (creature.classes?.length || 0); i++){
    const table = creature.classes[i]?.skillstable;
    if(!table) continue;
    const data = skill.classData.get(table) || skill.classData.get(table.toLowerCase());
    if(data?.isClassSkill) return true;
  }
  return false;
}

/**
 * GetSkillPointCostForSkillRank — class 1, cross-class 2.
 * Returns 0 when the skill is not usable by any of the creature's classes.
 */
export function getSkillPointCost(
  creature: SkillPointCreature,
  skillId: number,
  increasing: boolean = true
): number {
  const skill = creature.skills?.[skillId];
  if(!skill) return 0;

  const allClasses = !!(skill.canAllClassesUse?.() || (skill as any).allClassesCanUse);
  let listedForClass = false;

  for(let i = 0; i < (creature.classes?.length || 0); i++){
    const table = creature.classes[i]?.skillstable;
    if(!table) continue;
    const data = skill.classData.get(table) || skill.classData.get(table.toLowerCase());
    if(data){
      listedForClass = true;
    }
  }

  if(!allClasses && !listedForClass){
    return 0;
  }

  const cost = isClassSkill(creature, skillId) ? 1 : 2;
  return increasing ? cost : -cost;
}

/** Rank cap: character level + 3, halved for cross-class skills. `level` overrides the creature's level (level-up passes the new level). */
export function getMaxSkillRank(creature: SkillPointCreature, skillId: number, level: number = getCreatureLevel(creature)): number {
  const cap = (level & 0xff) + 3;
  if(isClassSkill(creature, skillId)){
    return cap;
  }
  return cap >> 1;
}

export function getCreatureRace(creature: SkillPointCreature): number {
  if(typeof creature.getRace === 'function'){
    return creature.getRace() | 0;
  }
  return (creature.race | 0);
}

/**
 * Whether this character may not train the skill. The player may train any;
 * companions only those skills.2da opens to them, with a further column for
 * droids. G0-T0 is the droid that can learn Stealth.
 */
export function isSkillBlockedForCreature(creature: SkillPointCreature, skillId: number): boolean {
  const skill = creature.skills?.[skillId];
  if(!skill) return true;
  if(creature.isOwnPlayerCharacter?.() || isGuestHero(creature)) return false;
  if(skill.npcCanUse === false) return true;
  if(getCreatureRace(creature) !== RACE_DROID || skill.droidCanUse !== false) return false;
  return !(skillId === SkillType.STEALTH && creature.getTag?.()?.toLowerCase() === 'g0t0');
}

/**
 * The skill a class recommends in `place` (1 is first), -1 when none. A place
 * the table skips goes to one of the skills marked 0, never to a blank one.
 */
export function getRecommendedSkill(skills: SkillPointTalent[], skillsTable: string, place: number): number {
  let unplaced = -1;
  let found = -1;
  for(let i = 0; i < skills.length; i++){
    const data = skills[i]?.classData.get(skillsTable) || skills[i]?.classData.get(skillsTable.toLowerCase());
    const recommended = data?.recommendedLevel ?? -1;
    if(recommended === place) return i;
    if(recommended === 0 && unplaced !== place){
      found = i;
      unplaced++;
    }
  }
  return found;
}

/**
 * Spends points on the recommended skills, best first: each is raised as far
 * as its cap or the points allow before the next one gets any. Changes `ranks`
 * and returns the points left.
 */
export function spendRecommendedSkillPoints(
  creature: SkillPointCreature,
  order: number[],
  ranks: number[],
  points: number,
  level?: number
): number {
  let left = points | 0;
  for(const skillId of order){
    if(left <= 0) break;
    if(skillId < 0 || isSkillBlockedForCreature(creature, skillId)) continue;
    const cost = getSkillPointCost(creature, skillId, true);
    if(cost <= 0) continue;
    const room = getMaxSkillRank(creature, skillId, level) - (ranks[skillId] | 0);
    const gained = Math.min(room, Math.floor(left / cost));
    if(gained <= 0) continue;
    ranks[skillId] = (ranks[skillId] | 0) + gained;
    left -= gained * cost;
  }
  return left;
}

export function canIncreaseSkillRank(
  creature: SkillPointCreature,
  skillId: number,
  currentRank: number,
  availablePoints: number,
  level?: number
): boolean {
  if(isSkillBlockedForCreature(creature, skillId)) return false;
  const cost = getSkillPointCost(creature, skillId, true);
  if(cost <= 0) return false;
  if(availablePoints < cost) return false;
  return (currentRank | 0) < getMaxSkillRank(creature, skillId, level);
}

export function canDecreaseSkillRank(
  currentRank: number,
  baselineRank: number
): boolean {
  return (currentRank | 0) > (baselineRank | 0);
}
