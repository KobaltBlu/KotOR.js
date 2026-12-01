/**
 * Feat choice rules for the feat chart (character creation and level-up).
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file feat-choice.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** The feat.2da columns the choice rules read. */
export interface FeatRequirementRow {
  minCharLevel?: number;
  minAttackBonus?: number;
  minStr?: number;
  minDex?: number;
  minInt?: number;
  minWis?: number;
  reqSkill?: number;
  prereqFeat1?: number | string;
  prereqFeat2?: number | string;
  orReqFeat0?: number | string;
  orReqFeat1?: number | string;
  orReqFeat2?: number | string;
  orReqFeat3?: number | string;
  orReqFeat4?: number | string;
}

/** The character a feat is being chosen for, as it will be after this level. */
export interface FeatChooser {
  /** Character level (all classes). */
  level: number;
  baseAttackBonus: number;
  str: number;
  dex: number;
  int: number;
  wis: number;
  /** Owns the feat or picked it this level. */
  hasFeat: (featId: number) => boolean;
  canUseSkill: (skillId: number) => boolean;
}

/** An empty feat reference: blank, `****`, negative or 0xFFFF. */
export function isUnsetFeatRef(value: unknown): boolean {
  if(value == null || value === '' || value === '****') return true;
  const n = Number(value);
  return !Number.isFinite(n) || n < 0 || n === 0xFFFF;
}

function atLeast(have: number, need: number | undefined): boolean {
  const n = Number(need);
  if(!Number.isFinite(n) || n <= 0) return true;
  return (have | 0) >= n;
}

/** Both prerequisite feats, and at least one of the "or" feats when any are listed. */
export function hasFeatPrereqs(feat: FeatRequirementRow, chooser: FeatChooser): boolean {
  if(!isUnsetFeatRef(feat.prereqFeat1) && !chooser.hasFeat(Number(feat.prereqFeat1))) return false;
  if(!isUnsetFeatRef(feat.prereqFeat2) && !chooser.hasFeat(Number(feat.prereqFeat2))) return false;
  const anyOf = [feat.orReqFeat0, feat.orReqFeat1, feat.orReqFeat2, feat.orReqFeat3, feat.orReqFeat4]
    .filter((id) => !isUnsetFeatRef(id))
    .map((id) => Number(id));
  if(anyOf.length && !anyOf.some((id) => chooser.hasFeat(id))) return false;
  return true;
}

/** Level, attack bonus, ability, prerequisite feat and skill requirements. */
export function featRequirementsMet(feat: FeatRequirementRow, chooser: FeatChooser): boolean {
  if(!feat) return false;
  if(!atLeast(chooser.level, feat.minCharLevel)) return false;
  if(!atLeast(chooser.baseAttackBonus, feat.minAttackBonus)) return false;
  if(!atLeast(chooser.str, feat.minStr)) return false;
  if(!atLeast(chooser.dex, feat.minDex)) return false;
  if(!atLeast(chooser.int, feat.minInt)) return false;
  if(!atLeast(chooser.wis, feat.minWis)) return false;
  if(!hasFeatPrereqs(feat, chooser)) return false;
  const skill = Number(feat.reqSkill);
  if(Number.isFinite(skill) && skill >= 0 && skill !== 0xFFFF && !chooser.canUseSkill(skill)) return false;
  return true;
}

/**
 * Which pick a class feat list entry can use (the class's `<table>_List`
 * column): 0 a normal pick, 1 either, 2 a bonus pick; 3 is granted and 4 is
 * off the list, so neither can be picked.
 */
export function featPickSlots(listStatus: number | false | undefined): { normal: boolean; bonus: boolean } {
  switch(listStatus){
    case 0: return { normal: true, bonus: false };
    case 1: return { normal: true, bonus: true };
    case 2: return { normal: false, bonus: true };
    default: return { normal: false, bonus: false };
  }
}

/** Whether these feats can all be paid for with the normal and bonus picks on hand. */
export function featPicksFit(
  slots: { normal: boolean; bonus: boolean }[],
  normalPicks: number,
  bonusPicks: number
): boolean {
  let normalOnly = 0;
  let bonusOnly = 0;
  for(const s of slots){
    if(!s.normal && !s.bonus) return false;
    if(s.normal && !s.bonus) normalOnly++;
    else if(s.bonus && !s.normal) bonusOnly++;
  }
  if(normalOnly > normalPicks || bonusOnly > bonusPicks) return false;
  return slots.length <= normalPicks + bonusPicks;
}
