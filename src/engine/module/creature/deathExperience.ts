import { logKill } from "@engine/combat/combatLog";
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { FeedbackOption } from '@engine/enums/engine/FeedbackOption';
import { TextSprite3DType } from '@engine/enums/engine/TextSprite3DType';
import { TextSprite3D } from '@engine/render/TextSprite3D';
import { GameState } from '@engine/runtime/GameState';
import type { Creature } from '@engine/module/creature/Creature';

/** Floating "XP" label shown over a killed creature. */
export const STRREF_FLYTEXT_XP = 0x9697;
/** The XP floaty lasts three seconds. */
export const XP_FLOATY_MS = 3000;
/** A faction reputation at or below this toward the player is hostile. */
export const HOSTILE_REPUTATION = 10;
/** Reputation used when a faction is outside the table. */
export const UNKNOWN_REPUTATION = 50;

/** Per-game constants of the kill experience rules. */
export interface DeathExperienceGameRules {
  /** exptable index the player level scan starts from. */
  maxLevelIndex: number;
  /** npc.2da row whose PercentXP scales all kill experience. */
  generalRow: number;
  /** npc.2da row whose PercentXP adds a bonus per party NPC. */
  npcBonusRow: number;
  /** TSL clamps the xptable lookup to row 30 and column 31. */
  clampTable: boolean;
  /** TSL adjusts the challenge rating by the creature's autobalance set. */
  autobalance: boolean;
}

export const K1_DEATH_EXPERIENCE: DeathExperienceGameRules = {
  maxLevelIndex: 20,
  generalRow: 9,
  npcBonusRow: 10,
  clampTable: false,
  autobalance: false,
};

export const TSL_DEATH_EXPERIENCE: DeathExperienceGameRules = {
  maxLevelIndex: 50,
  generalRow: 13,
  npcBonusRow: 14,
  clampTable: true,
  autobalance: true,
};

/** A 2DA as loaded by TwoDAManager (columns include the row label column). */
export interface DeathExperienceTable {
  columns?: string[];
  rows?: Record<string | number, Record<string, unknown>>;
}

/** Numeric 2DA cell; blank, "****" or missing cells have no value. */
export function tableNumber(table: DeathExperienceTable | undefined, row: number, column: string): number | undefined {
  const raw = table?.rows?.[row]?.[column] ?? table?.rows?.[row]?.[column.toLowerCase()];
  if(raw === undefined || raw === null || raw === '' || raw === '****') return undefined;
  const value = typeof raw === 'number' ? raw : parseFloat(String(raw));
  return Number.isFinite(value) ? value : undefined;
}

/**
 * xptable cell by data column index. Column 0 is the level label, so the
 * challenge rating column is cr + 1.
 */
export function xpTableValue(table: DeathExperienceTable | undefined, row: number, columnIndex: number): number {
  const columns = (table?.columns ?? []).filter((c) => c !== '__rowlabel' && c !== '(Row Label)');
  const column = columns[columnIndex];
  if(column === undefined) return 0;
  return tableNumber(table, row, column) ?? 0;
}

/** The player's level by experience: the highest exptable entry it has reached. */
export function playerLevelForExperience(experience: number, expList: ArrayLike<number>, maxLevelIndex: number): number {
  for(let i = maxLevelIndex; i >= 0; i--){
    const needed = expList[i];
    if(typeof needed === 'number' && needed <= experience) return i + 1;
  }
  return 1;
}

/**
 * Challenge rating used for kill experience. TSL creatures with an
 * autobalance set (and not in the party) rate as the player level at their
 * spawn plus the set's CRMod, never below 0.
 */
export function deathExperienceChallengeRating(
  challengeRating: number,
  rules: DeathExperienceGameRules,
  autobalance?: { multiplierSet: number; pcLevelAtSpawn: number; inParty: boolean; crMod: number | undefined },
): number {
  let cr = Math.trunc(challengeRating || 0);
  if(rules.autobalance && autobalance && !autobalance.inParty && (autobalance.multiplierSet | 0) !== 0){
    const level = (autobalance.pcLevelAtSpawn | 0) < 1 ? 1 : (autobalance.pcLevelAtSpawn | 0);
    cr = level + (autobalance.crMod | 0);
    if(cr < 0) cr = 0;
  }
  return cr;
}

/** Base kill experience: xptable[level - 1][cr] scaled by the general PercentXP. */
export function calculateDeathExperience(
  playerLevel: number,
  challengeRating: number,
  rules: DeathExperienceGameRules,
  xptable: DeathExperienceTable | undefined,
  generalPercent: number,
): number {
  let row = playerLevel - 1;
  let column = challengeRating + 1;
  if(rules.clampTable){
    if(row > 30) row = 30;
    if(column > 31) column = 31;
  }
  return (generalPercent || 0) * 0.01 * xpTableValue(xptable, row, column);
}

/** Kill experience with the per-NPC bonus applied. */
function deathExperienceWithBonus(base: number, npcBonusPercent: number, partyNpcCount: number): number {
  const xp = Math.fround(base);
  return (npcBonusPercent | 0) > 0
    ? Math.fround(xp * ((npcBonusPercent | 0) * 0.01 * partyNpcCount + 1))
    : xp;
}

/** Experience the party receives: the per-NPC bonus applied, rounded up. */
export function deathExperienceAward(base: number, npcBonusPercent: number, partyNpcCount: number): number {
  return Math.ceil(deathExperienceWithBonus(base, npcBonusPercent, partyNpcCount));
}

function rulesForGame(): DeathExperienceGameRules {
  return GameState.GameKey === GameEngineType.TSL ? TSL_DEATH_EXPERIENCE : K1_DEATH_EXPERIENCE;
}

/** Reputation between the creature's faction and the player faction. */
function playerFactionReputation(creature: Creature): number {
  const id = creature.faction?.id ?? -1;
  if(!(id >= 1)) return UNKNOWN_REPUTATION;
  const faction = GameState.FactionManager?.factions?.get(id);
  const rep = faction?.reputations?.[0]?.reputation;
  return typeof rep === 'number' ? rep : UNKNOWN_REPUTATION;
}

/**
 * Award the party experience for a killed creature and float the amount over
 * it. Only hostile creatures outside the party count.
 */
export function applyDeathExperience(creature: Creature): number {
  const PM = GameState.PartyManager;
  if(!creature || !PM) return 0;
  if(creature === PM.Player) return 0;
  if(PM.party?.includes(creature)) return 0;
  if(playerFactionReputation(creature) > HOSTILE_REPUTATION) return 0;

  const player = PM.Player;
  if(!player) return 0;

  const rules = rulesForGame();
  const tables = GameState.TwoDAManager?.datatables;
  const npc = tables?.get('npc') as DeathExperienceTable | undefined;
  const expList = GameState.SWRuleSet?.expTable?.expList ?? [];
  const level = playerLevelForExperience(player.experience | 0, expList, rules.maxLevelIndex);

  const autobalanceRow = creature.multiplierSet | 0;
  const cr = deathExperienceChallengeRating(creature.challengeRating, rules, {
    multiplierSet: autobalanceRow,
    pcLevelAtSpawn: creature.pcLevelAtSpawn | 0,
    inParty: false,
    crMod: autobalanceRow ? tableNumber(tables?.get('autobalance') as DeathExperienceTable, autobalanceRow, 'crmod') : undefined,
  });

  const base = calculateDeathExperience(
    level, cr, rules,
    tables?.get('xptable') as DeathExperienceTable | undefined,
    tableNumber(npc, rules.generalRow, 'percentxp') ?? 0,
  );
  const partyNpcCount = (PM.party ?? []).filter((m) => m && m !== PM.Player).length;
  const npcBonus = Math.trunc(tableNumber(npc, rules.npcBonusRow, 'percentxp') ?? 0);
  const award = deathExperienceAward(base, npcBonus, partyNpcCount);

  // The log rounds down what the party receives rounded up.
  logKill(creature, creature.combatData?.lastDamager, deathExperienceWithBonus(base, npcBonus, partyNpcCount));

  PM.GiveXP(award, false);

  if(GameState.FeedbackMessageManager?.GetFeedbackTypeEnabled?.(FeedbackOption.FloatingNumbers)){
    const label = GameState.TLKManager?.GetStringById(STRREF_FLYTEXT_XP)?.Value || 'XP';
    TextSprite3D.CreateOnObject(creature, `${label} ${award}`, TextSprite3DType.INFORMATION, XP_FLOATY_MS);
  }
  return award;
}
