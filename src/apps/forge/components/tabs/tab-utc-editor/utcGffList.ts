/**
 * GFF-shaped row helpers for UTC editor fallbacks when 2DA / SWRuleSet tables are empty.
 *
 * @file utcGffList.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GFFDataType } from "@core/enums/resource/GFFDataType";

export interface UTCGFFFeatRow {
  Feat: number;
}

export interface UTCGFFSkillRankRow {
  Rank: number;
}

export interface UTCFeatLike {
  label?: string;
  prereqFeat1?: number;
  prereqFeat2?: number;
}

export interface UTCSpellLike {
  userType?: number;
  prerequisites?: number[];
}

export interface UTCClassLike {
  label?: string;
}

export function utcRuleSetHasFeatGrid(feats: UTCFeatLike[] | undefined): boolean {
  return (feats || []).some((feat) => feat?.label != '' && feat.prereqFeat2 == -1 && feat.prereqFeat1 == -1);
}

export function utcRuleSetHasSpellGrid(spells: UTCSpellLike[] | undefined, userType: 1 | 2): boolean {
  return (spells || []).some((spell) => spell?.userType == userType && (spell.prerequisites || []).length == 0);
}

export function utcRuleSetHasClassOptions(classes: UTCClassLike[] | undefined): boolean {
  return (classes || []).some((cls) => !!cls?.label);
}

export function utcRuleSetHasSkillGrid(skills: unknown[] | undefined): boolean {
  return (skills || []).length > 0;
}

export function featIdsToGffRows(ids: number[] | undefined): UTCGFFFeatRow[] {
  return (ids || []).map((Feat) => ({ Feat: Feat || 0 }));
}

export function featGffRowsToIds(rows: UTCGFFFeatRow[] | undefined): number[] {
  return (rows || []).map((row) => row.Feat || 0);
}

export function skillRanksToGffRows(ranks: number[] | undefined): UTCGFFSkillRankRow[] {
  return (ranks || []).map((Rank) => ({ Rank: Rank || 0 }));
}

export function skillGffRowsToRanks(rows: UTCGFFSkillRankRow[] | undefined): number[] {
  return (rows || []).map((row) => row.Rank || 0);
}

export const UTC_FEAT_GFF_COLUMNS = [{ key: "Feat" as const, label: "Feat", type: GFFDataType.WORD }];
export const UTC_KNOWN_SPELL_GFF_COLUMNS = [
  { key: "spell" as const, label: "Spell", type: GFFDataType.WORD },
  { key: "spellMetaMagic" as const, label: "SpellMetaMagic", type: GFFDataType.BYTE },
  { key: "spellFlags" as const, label: "SpellFlags", type: GFFDataType.BYTE },
];
export const UTC_SPEC_ABILITY_GFF_COLUMNS = [
  { key: "spell" as const, label: "Spell", type: GFFDataType.WORD },
  { key: "spellCasterLevel" as const, label: "SpellCasterLevel", type: GFFDataType.BYTE },
  { key: "spellFlags" as const, label: "SpellFlags", type: GFFDataType.BYTE },
];
export const UTC_CLASS_GFF_COLUMNS = [
  { key: "class" as const, label: "Class", type: GFFDataType.WORD },
  { key: "level" as const, label: "ClassLevel", type: GFFDataType.BYTE },
];
export const UTC_SKILL_GFF_COLUMNS = [{ key: "Rank" as const, label: "Rank", type: GFFDataType.WORD }];
