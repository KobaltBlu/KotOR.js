/**
 * TSL workbench / chemical helpers — create-item / create-medical cost rules.
 *
 * Chemical create cost: max(1, GetCost >> 1)
 * Component create/breakdown piece value: max(1, GetCost / 20)
 * NWScript GetChemicalPieceValue / GetItemComponentPieceValue: GetCost / 20
 */

/** chemicalcreate.2da group, in the order of the BTN_CREATE_* filters. */
export const CHEMICAL_CREATE_GROUPS = {
  HEALTH: 0,
  STIMS: 1,
  MINES: 2,
  GRENADES: 3,
} as const;

/** itemcreate.2da group, in the order of the BTN_CREATE_* filters. */
export const COMPONENT_CREATE_GROUPS = {
  ARMOR: 0,
  RANGED: 1,
  MELEE: 2,
  LIGHTSABER: 3,
  MISC: 4,
} as const;

/** Repair — scales what the workbench gives back for a breakdown. */
export const SKILL_REPAIR = 5;

/** Treat Injury — GUI skill rank for discount UI. */
export const SKILL_TREAT_INJURY = 7;

export function chemicalCreateCost(goldPieceValue: number): number {
  const half = (goldPieceValue | 0) >>> 1;
  return half < 1 ? 1 : half;
}

export function componentPieceValue(goldPieceValue: number): number {
  const pieces = Math.floor((goldPieceValue | 0) / 20);
  return pieces < 1 ? 1 : pieces;
}

/** NWScript GetChemicalPieceValue / GetItemComponentPieceValue — integer divide, may be 0. */
export function nwscriptPieceValue(goldPieceValue: number): number {
  return Math.floor((goldPieceValue | 0) / 20);
}

/** Skill rank / 20, at most 1. */
export function treatInjuryDiscountFactor(skillRank: number): number {
  const f = (skillRank | 0) / 20;
  return f >= 1 ? 1 : f;
}

export interface CraftRecipeRow {
  rowIndex: number;
  label: string;
  group: number;
  skillLevel: number;
  baseSkill: number;
  /** ItemCreate only */
  skill?: number;
  level?: number;
  align?: number;
}

export function parseChemicalCreateRow(row: any, rowIndex: number): CraftRecipeRow | undefined {
  if(!row) return undefined;
  const label = String(row.label ?? row.Label ?? '').trim();
  if(!label || label === '****') return undefined;
  return {
    rowIndex,
    label,
    group: parseInt(row.group ?? row.Group ?? '0', 10) | 0,
    skillLevel: parseInt(row.skillLevel ?? row.skilllevel ?? '0', 10) | 0,
    baseSkill: parseInt(row.base_skill ?? row.baseSkill ?? '0', 10) | 0,
  };
}

export function parseItemCreateRow(row: any, rowIndex: number): CraftRecipeRow | undefined {
  if(!row) return undefined;
  const label = String(row.label ?? row.Label ?? '').trim();
  if(!label || label === '****') return undefined;
  return {
    rowIndex,
    label,
    group: parseInt(row.group ?? row.Group ?? '0', 10) | 0,
    skillLevel: parseInt(row.skill ?? row.Skill ?? '0', 10) | 0,
    baseSkill: parseInt(row.base_skill ?? row.baseSkill ?? '0', 10) | 0,
    skill: parseInt(row.skill ?? row.Skill ?? '0', 10) | 0,
    level: parseInt(row.level ?? row.Level ?? '0', 10) | 0,
    align: parseInt(row.align ?? row.Align ?? '0', 10) | 0,
  };
}

/** A recipe is listed when skillLevel <= GetSkillRank(base_skill) + 8 && group match. */
export function chemicalRecipeVisible(
  recipe: CraftRecipeRow,
  group: number,
  getSkillRank: (skill: number) => number
): boolean {
  if(recipe.group !== group) return false;
  return recipe.skillLevel <= (getSkillRank(recipe.baseSkill) | 0) + 8;
}

/** ItemCreate SetItemList gate (group + skill+8 + optional level/align). */
export function itemCreateRecipeVisible(
  recipe: CraftRecipeRow,
  group: number,
  getSkillRank: (skill: number) => number,
  creatureLevel: number,
  alignBucket: number
): boolean {
  if(recipe.group !== group) return false;
  const skillReq = recipe.skill ?? recipe.skillLevel;
  if(skillReq > (getSkillRank(recipe.baseSkill) | 0) + 8) return false;
  if((recipe.level | 0) > 0 && (recipe.level | 0) > (creatureLevel | 0)) return false;
  if((recipe.align | 0) > 0 && (recipe.align | 0) !== (alignBucket | 0)) return false;
  return true;
}

/**
 * Good/Evil alignment bucket for ItemCreate `align` column.
 * uses short at stats thresholds 0x29 / 0x3c → buckets 3 / 1 / 2.
 */
export function itemCreateAlignBucket(goodEvil: number): number {
  const ge = goodEvil | 0;
  if(ge < 0x29) return 3;
  if(ge < 0x3c) return 1;
  return 2;
}

/**
 * What breaking an item down gives back: max(1, floor(sellValue × skill factor)).
 * The skill is Treat Injury at the lab station, Repair at the workbench.
 */
export function craftBreakdownValue(sellValue: number, factor: number): number {
  const value = Math.floor((sellValue | 0) * factor);
  return value < 1 ? 1 : value;
}

/** Above this many chemicals/components, creating an item asks first: 50 per character level (50 with no character). */
export function craftCreateConfirmLimit(level?: number): number {
  if(level === undefined) return 50;
  return (level & 0xff) * 50;
}

/** Above this many chemicals/components, breaking an item down asks first: 50 per level, at most 250. */
export function craftBreakdownConfirmLimit(level?: number): number {
  if(level === undefined) return 250;
  const limit = (level & 0xff) * 50;
  return limit > 250 ? 250 : limit;
}

/**
 * The chemicalcreate rows in table order. The walk stops at the first row
 * missing its label, group, skill level or base skill.
 */
export function readChemicalCreateRows(rows: any[]): CraftRecipeRow[] {
  const out: CraftRecipeRow[] = [];
  const missing = (v: unknown) => v === undefined || v === null || String(v).trim() === '' || String(v).trim() === '****';
  for(let i = 0; i < rows.length; i++){
    const row = rows[i];
    if(!row) break;
    const skillLevel = row.skillLevel ?? row.skilllevel;
    if(missing(row.label) || missing(row.group) || missing(skillLevel) || missing(row.base_skill)) break;
    const recipe = parseChemicalCreateRow(row, i);
    if(!recipe) break;
    out.push(recipe);
  }
  return out;
}

/** Skill rank / 20, at most 1 (Repair at the workbench). */
export const craftSkillFactor = treatInjuryDiscountFactor;

/**
 * The itemcreate rows in table order. The walk stops at the first row missing
 * its group, skill, level, align or base skill.
 */
export function readItemCreateRows(rows: any[]): CraftRecipeRow[] {
  const out: CraftRecipeRow[] = [];
  const missing = (v: unknown) => v === undefined || v === null || String(v).trim() === '' || String(v).trim() === '****';
  for(let i = 0; i < rows.length; i++){
    const row = rows[i];
    if(!row) break;
    if(missing(row.group) || missing(row.skill) || missing(row.level) || missing(row.align) || missing(row.base_skill)) break;
    const recipe = parseItemCreateRow(row, i);
    if(!recipe) continue;
    out.push(recipe);
  }
  return out;
}
