import { isGuestHero } from "@engine/multiplayer/hero/storyParty";
import { GameEngineType } from "@core/enums/engine";
import { SkillType } from "@core/enums/nwscript/SkillType";
import type { CreatureClass } from "@engine/combat/CreatureClass";
import {
  computeSkillPointsGained,
  getCreatureIntelligence,
  getCreatureRace,
  spendRecommendedSkillPoints,
  type SkillPointCreature,
} from "@engine/rules/skillPoints";

/**
 * ability index for attribute_index / LevelUp.
 * Order is STR,DEX,CON,INT,WIS,CHA (not CharGenAttribute).
 */
export enum LevelUpAbilityIndex {
  NONE = -1,
  STR = 0,
  DEX = 1,
  CON = 2,
  INT = 3,
  WIS = 4,
  CHA = 5,
}

/** Pending level draft mirroring. */
export interface LevelUpDraft {
  classId: number;
  /** New class level after this level-up (1-based). */
  newClassLevel: number;
  /** Total character level after this level-up. */
  newTotalLevel: number;
  attributeIndex: LevelUpAbilityIndex;
  hpChange: number;
  fpChange: number;
  /** Per-skill rank increases (length SkillType.MAX_SKILLS). */
  skillRankChanges: number[];
  skillPointsRemaining: number;
  skillPointsBudget: number;
  feats: number[];
  spellsAdded: number[];
  spellsRemoved: number[];
  featPicksRemaining: number;
  powerPicksRemaining: number;
  /** Feat picks this level from the class's regular column (normal-list feats). */
  normalFeatPicks: number;
  /** Feat picks this level from the class's bonus column (bonus-list feats). */
  bonusFeatPicks: number;
  /** Ability the draft starts with; the abilities step resets to it. */
  defaultAttributeIndex: LevelUpAbilityIndex;
  /** Force powers the class hands out at this level without a pick (TSL). */
  grantedSpells: number[];
  hasAbilityStep: boolean;
  hasSkillsStep: boolean;
  hasFeatsStep: boolean;
  hasPowersStep: boolean;
}

/** Persisted entry (LvlStatList element). */
export interface LevelStatRecord {
  classId: number;
  hpChange: number;
  fpChange: number;
  /** Ability bump index; -1 / NONE means omit LvlStatAbility on save. */
  attributeIndex: LevelUpAbilityIndex;
  skillRankChanges: number[];
  skillPointsRemaining: number;
  feats: number[];
  spellsAdded: number[];
  spellsRemoved: number[];
}

export function createEmptyLevelStatRecord(): LevelStatRecord {
  return {
    classId: 0,
    hpChange: 0,
    fpChange: 0,
    attributeIndex: LevelUpAbilityIndex.NONE,
    skillRankChanges: new Array(SkillType.MAX_SKILLS).fill(0),
    skillPointsRemaining: 0,
    feats: [],
    spellsAdded: [],
    spellsRemoved: [],
  };
}

/** Snapshot a committed level-up draft into a LvlStatList record. */
export function levelStatRecordFromDraft(draft: LevelUpDraft): LevelStatRecord {
  return {
    classId: draft.classId | 0,
    hpChange: draft.hpChange | 0,
    fpChange: draft.fpChange | 0,
    attributeIndex: draft.attributeIndex,
    skillRankChanges: draft.skillRankChanges.slice(0, SkillType.MAX_SKILLS),
    skillPointsRemaining: draft.skillPointsRemaining | 0,
    feats: draft.feats.slice(),
    spellsAdded: draft.spellsAdded.slice(),
    spellsRemoved: draft.spellsRemoved.slice(),
  };
}

export function primaryAbilityToIndex(primary: string): LevelUpAbilityIndex {
  switch((primary || '').toLowerCase()){
    case 'str': return LevelUpAbilityIndex.STR;
    case 'dex': return LevelUpAbilityIndex.DEX;
    case 'con': return LevelUpAbilityIndex.CON;
    case 'int': return LevelUpAbilityIndex.INT;
    case 'wis': return LevelUpAbilityIndex.WIS;
    case 'cha': return LevelUpAbilityIndex.CHA;
    default: return LevelUpAbilityIndex.NONE;
  }
}

/** Ability bump every fourth character level (4/8/12/16/20), counted across all classes. */
export function shouldOfferAbilityBump(newTotalLevel: number): boolean {
  return ((newTotalLevel | 0) & 3) === 0;
}

export function getFeatPicksForLevel(classData: CreatureClass, newClassLevel: number): number {
  if(!classData || newClassLevel < 1) return 0;
  const idx = (newClassLevel | 0) - 1;
  const regular = classData.featGainPoints?.[idx] | 0;
  return regular > 0 ? regular : 0;
}

export function getBonusFeatPicksForLevel(classData: CreatureClass, newClassLevel: number): number {
  if(!classData || newClassLevel < 1) return 0;
  const idx = (newClassLevel | 0) - 1;
  const bonuses = (classData as any).featGainBonuses as number[] | undefined;
  const bonus = bonuses?.[idx] | 0;
  return bonus > 0 ? bonus : 0;
}

export function getTotalFeatPicksForLevel(classData: CreatureClass, newClassLevel: number): number {
  return getFeatPicksForLevel(classData, newClassLevel) + getBonusFeatPicksForLevel(classData, newClassLevel);
}

export function getPowerPicksForLevel(classData: CreatureClass, newClassLevel: number): number {
  if(!classData || newClassLevel < 1) return 0;
  if(!classData.spellcaster && !(classData.forcedie > 0)) return 0;
  const idx = (newClassLevel | 0) - 1;
  const picks = classData.spellGainPoints?.[idx] | 0;
  return picks > 0 ? picks : 0;
}

export function createEmptyDraft(): LevelUpDraft {
  return {
    classId: -1,
    newClassLevel: 1,
    newTotalLevel: 1,
    attributeIndex: LevelUpAbilityIndex.NONE,
    hpChange: 0,
    fpChange: 0,
    skillRankChanges: new Array(SkillType.MAX_SKILLS).fill(0),
    skillPointsRemaining: 0,
    skillPointsBudget: 0,
    feats: [],
    spellsAdded: [],
    spellsRemoved: [],
    featPicksRemaining: 0,
    powerPicksRemaining: 0,
    normalFeatPicks: 0,
    bonusFeatPicks: 0,
    defaultAttributeIndex: LevelUpAbilityIndex.NONE,
    grantedSpells: [],
    hasAbilityStep: false,
    hasSkillsStep: false,
    hasFeatsStep: false,
    hasPowersStep: false,
  };
}

export interface LevelUpCreatureLike {
  classes: CreatureClass[];
  skills: { rank: number }[];
  skillPoints?: number;
  getTotalClassLevel?: (subtractNegatives?: boolean) => number;
  getINT?: (calculateBonuses?: boolean) => number;
  int?: number;
  getMainClass?: () => CreatureClass | false;
}

/**
 * Build a blank draft for leveling the last class (AutoLevelup class pick).
 */
export function beginLevelUpDraft(
  creature: LevelUpCreatureLike,
  gameKey: GameEngineType,
  classData?: CreatureClass
): LevelUpDraft | null {
  const cls = classData || creature.getMainClass() || creature.classes?.[creature.classes.length - 1];
  if(!cls) return null;

  const currentClassLevel = cls.level | 0;
  const newClassLevel = currentClassLevel + 1;
  const currentTotal = typeof creature.getTotalClassLevel === 'function'
    ? creature.getTotalClassLevel(false)
    : creature.classes.reduce((s, c) => s + (c.level | 0), 0);
  const newTotalLevel = currentTotal + 1;

  const leftover = (creature.skillPoints | 0);
  const skillBudget = leftover + computeSkillPointsGained(
    parseInt(String(cls.skillpointbase), 10) || 0,
    getCreatureIntelligence(creature as any),
    newTotalLevel,
    gameKey
  );

  const featPicks = getTotalFeatPicksForLevel(cls, newClassLevel);
  const powerPicks = getPowerPicksForLevel(cls, newClassLevel);
  const hasAbility = shouldOfferAbilityBump(newTotalLevel);

  const draft = createEmptyDraft();
  draft.classId = cls.id;
  draft.newClassLevel = newClassLevel;
  draft.newTotalLevel = newTotalLevel;
  draft.attributeIndex = hasAbility ? primaryAbilityToIndex(cls.primaryabil) : LevelUpAbilityIndex.NONE;
  draft.defaultAttributeIndex = draft.attributeIndex;
  draft.hpChange = cls.hitdie | 0;
  draft.fpChange = cls.forcedie | 0;
  draft.skillPointsBudget = skillBudget;
  draft.skillPointsRemaining = skillBudget;
  draft.featPicksRemaining = featPicks;
  draft.normalFeatPicks = getFeatPicksForLevel(cls, newClassLevel);
  draft.bonusFeatPicks = getBonusFeatPicksForLevel(cls, newClassLevel);
  draft.powerPicksRemaining = powerPicks;
  if(gameKey === GameEngineType.TSL){
    const levels = creature.classes.map((c) => ({ id: c.id, level: c === cls ? newClassLevel : (c.level | 0) }));
    draft.grantedSpells = grantedForcePowers(levels);
  }
  draft.hasAbilityStep = hasAbility;
  draft.hasSkillsStep = skillBudget > 0;
  draft.hasFeatsStep = featPicks > 0;
  draft.hasPowersStep = powerPicks > 0;
  return draft;
}

/**
 * AutoLevelup skill spend: the class's recommended skills in `order`, best
 * first. K1 goes by the class being raised alone, for the cap and for what
 * counts as a class skill; TSL by the whole character.
 */
export function autoSpendSkillPoints(
  creature: LevelUpCreatureLike,
  draft: LevelUpDraft,
  order: number[],
  gameKey: GameEngineType
): void {
  const whole = creature as unknown as SkillPointCreature;
  const byClass = gameKey !== GameEngineType.TSL;
  const trainee: SkillPointCreature = !byClass ? whole : {
    classes: creature.classes.filter((c) => c.id === draft.classId),
    skills: whole.skills,
    getRace: () => getCreatureRace(whole),
    isOwnPlayerCharacter: () => !!whole.isOwnPlayerCharacter?.() || isGuestHero(whole),
  };
  const before = creature.skills.map((skill, i) => (skill?.rank | 0) + (draft.skillRankChanges[i] | 0));
  const after = before.slice();
  draft.skillPointsRemaining = spendRecommendedSkillPoints(
    trainee, order, after, draft.skillPointsRemaining, byClass ? draft.newClassLevel : draft.newTotalLevel
  );
  for(let i = 0; i < after.length; i++){
    draft.skillRankChanges[i] = (draft.skillRankChanges[i] | 0) + after[i] - before[i];
  }
}

/**
 * K1's automatic level-up counts the level of the class being raised where the
 * level-up screen counts the character's: the ability point comes every fourth
 * class level, and a new class starts with its first level's skill points. A
 * Jedi gets one Force power, whatever the class table says.
 */
export function useClassLevelForAutoLevelUp(
  creature: LevelUpCreatureLike,
  draft: LevelUpDraft,
  cls: CreatureClass
): void {
  const hasAbility = shouldOfferAbilityBump(draft.newClassLevel);
  draft.attributeIndex = hasAbility ? primaryAbilityToIndex(cls.primaryabil) : LevelUpAbilityIndex.NONE;
  draft.defaultAttributeIndex = draft.attributeIndex;
  draft.hasAbilityStep = hasAbility;
  draft.skillPointsBudget = (creature.skillPoints | 0) + computeSkillPointsGained(
    parseInt(String(cls.skillpointbase), 10) || 0,
    getCreatureIntelligence(creature as any),
    draft.newClassLevel,
    GameEngineType.KOTOR
  );
  draft.skillPointsRemaining = draft.skillPointsBudget;
  draft.hasSkillsStep = draft.skillPointsBudget > 0;
  draft.powerPicksRemaining = cls.id >= 3 && cls.id <= 5 ? 1 : 0;
  draft.hasPowersStep = draft.powerPicksRemaining > 0;
}

export function canChooseFeatOnDraft(
  hasFeat: (id: number) => boolean,
  draft: LevelUpDraft,
  featId: number
): boolean {
  if(featId < 0) return false;
  if(hasFeat(featId)) return false;
  if(draft.feats.indexOf(featId) >= 0) return false;
  return draft.featPicksRemaining > 0;
}

export function addFeatToDraft(draft: LevelUpDraft, featId: number): boolean {
  if(draft.featPicksRemaining <= 0) return false;
  if(draft.feats.indexOf(featId) >= 0) return false;
  draft.feats.push(featId);
  draft.featPicksRemaining--;
  return true;
}

export function addSpellToDraft(draft: LevelUpDraft, spellId: number): boolean {
  if(draft.powerPicksRemaining <= 0) return false;
  if(draft.spellsAdded.indexOf(spellId) >= 0) return false;
  draft.spellsAdded.push(spellId);
  draft.powerPicksRemaining--;
  return true;
}

export function removeSpellFromDraft(draft: LevelUpDraft, spellId: number): boolean {
  const index = draft.spellsAdded.indexOf(spellId);
  if(index < 0) return false;
  draft.spellsAdded.splice(index, 1);
  draft.powerPicksRemaining++;
  return true;
}

export function validateLevelUpDraft(draft: LevelUpDraft): boolean {
  if(draft.classId < 0) return false;
  if(draft.hasAbilityStep && draft.attributeIndex < 0) return false;
  if(draft.hasFeatsStep && draft.featPicksRemaining > 0) return false;
  if(draft.hasPowersStep && draft.powerPicksRemaining > 0) return false;
  // Skills may leave leftover points (stores skill_points_remaining).
  return true;
}

/** The level-up steps that can be cleared and redone. */
export enum LevelUpStep {
  ABILITIES = 0,
  SKILLS = 1,
  FEATS = 2,
  POWERS = 3,
}

/** Undo one step's choices, as stepping back onto it does. */
export function clearLevelUpStep(draft: LevelUpDraft, step: LevelUpStep): void {
  switch(step){
    case LevelUpStep.ABILITIES:
      draft.attributeIndex = draft.defaultAttributeIndex;
      break;
    case LevelUpStep.SKILLS:
      draft.skillRankChanges = new Array(SkillType.MAX_SKILLS).fill(0);
      draft.skillPointsRemaining = draft.skillPointsBudget;
      break;
    case LevelUpStep.FEATS:
      draft.feats = [];
      draft.featPicksRemaining = (draft.normalFeatPicks | 0) + (draft.bonusFeatPicks | 0);
      break;
    case LevelUpStep.POWERS:
      draft.powerPicksRemaining += draft.spellsAdded.length;
      draft.spellsAdded = [];
      draft.spellsRemoved = [];
      break;
  }
}

/** TSL's Jedi classes: the three base classes and the six prestige classes. */
export function isTSLJediClass(classId: number): boolean {
  return (classId >= 3 && classId <= 5) || (classId >= 11 && classId <= 16);
}

/** TSL lightsaber forms each base Jedi class learns at Jedi levels 11 to 14. */
const TSL_JEDI_FORMS: Record<number, number[]> = {
  3: [258, 259, 260, 265],
  4: [258, 265, 259, 260],
  5: [258, 260, 265, 259],
};

/** TSL prestige class powers, by the prestige class level that grants them. */
const TSL_PRESTIGE_POWERS: Record<number, Record<number, number>> = {
  12: { 1: 167, 5: 168, 9: 169, 13: 170, 17: 171 },
  13: { 1: 156, 7: 157, 13: 158 },
  14: { 1: 164, 5: 165, 9: 166 },
  15: { 1: 144, 5: 145, 9: 146, 13: 147, 17: 148 },
  16: { 1: 156, 7: 157, 13: 158 },
};

/**
 * Force powers TSL hands out with a level, with no pick: a lightsaber form at
 * Jedi levels 11 to 14, and the prestige class powers at the level of the
 * last class taken. `classes` holds every class at its level after the level-up.
 */
export function grantedForcePowers(classes: { id: number; level: number }[]): number[] {
  const lastLevel = classes[classes.length - 1]?.level | 0;
  const jediLevel = classes.reduce((sum, c) => sum + (isTSLJediClass(c.id) ? (c.level | 0) : 0), 0);
  const out: number[] = [];
  for(const c of classes){
    const forms = TSL_JEDI_FORMS[c.id];
    if(forms){
      const form = forms[jediLevel - 11];
      if(form != null) out.push(form);
      continue;
    }
    const power = TSL_PRESTIGE_POWERS[c.id]?.[lastLevel];
    if(power != null) out.push(power);
  }
  return out;
}
