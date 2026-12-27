/**
 * Force power level-up rules: which powers a Jedi class may learn at a
 * character level (the class's level column in spells.2da), how powers chain
 * into the three-slot chart rows (prerequisites), and which powers the
 * Recommended button takes (light_recom / dark_recom by alignment).
 */

/** What the chart reads from a spells.2da row (TalentSpell). */
export interface ForcePowerRow {
  id: number;
  label?: string;
  /** 1 = force power. */
  userType: number;
  prerequisites: number[];
  light_recom?: number;
  dark_recom?: number;
}

/** spells.2da level column for each force-using class id (classes.2da rows). */
const CLASS_LEVEL_COLUMNS: Readonly<Record<number, string>> = {
  3: 'guardian',
  4: 'consular',
  5: 'sentinel',
  11: 'weaponmaster',
  12: 'jedimaster',
  13: 'watchman',
  14: 'marauder',
  15: 'sithlord',
  16: 'assassin',
};

/** Affect Mind and Dominate Mind: only the player's character can learn them. */
const PLAYER_ONLY_POWERS: ReadonlySet<number> = new Set([6, 14]);

export function isPlayerOnlyPower(spellId: number): boolean {
  return PLAYER_ONLY_POWERS.has(spellId);
}

export function isForcePower(spell: ForcePowerRow | null | undefined): spell is ForcePowerRow {
  return !!spell && spell.userType === 1 && spell.label !== '****';
}

/** Character level a class needs for a power; undefined when the class can't learn it. */
export function forcePowerRequiredLevel(spell: ForcePowerRow, classId: number): number | undefined {
  const column = CLASS_LEVEL_COLUMNS[classId];
  if (!column) return undefined;
  const value = Number((spell as unknown as Record<string, unknown>)[column]);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
}

/**
 * The chart rows: each power without prerequisites starts a row, followed by
 * the powers that build on it (the next tier names the previous as its last
 * prerequisite), up to three; in spells.2da order.
 */
export function buildForcePowerChart<T extends ForcePowerRow>(spells: readonly (T | null | undefined)[]): T[][] {
  const powers = spells.filter(isForcePower) as T[];
  const nextOf = new Map<number, T>();
  for (const power of powers) {
    const prereqs = power.prerequisites ?? [];
    if (prereqs.length) nextOf.set(prereqs[prereqs.length - 1], power);
  }
  const rows: T[][] = [];
  for (const power of powers) {
    if ((power.prerequisites ?? []).length) continue;
    const row: T[] = [power];
    let next = nextOf.get(power.id);
    while (next && row.length < 3 && !row.includes(next)) {
      row.push(next);
      next = nextOf.get(next.id);
    }
    rows.push(row);
  }
  return rows;
}

/** TSL powers that can't be learned by levelling: the player's own chart hints at the ones not known yet. */
const SECRET_POWERS = [176, 177, 178, 179, 180, 182, 270];

interface PowerHolder {
  isPlayerCharacter?: () => boolean;
  getHasSpell?: (id: number) => boolean;
}

/** Whether TSL shows this power as an unknown entry on the character's chart. */
export function isUnknownSecretPower(creature: PowerHolder | undefined, spellId: number): boolean {
  return SECRET_POWERS.includes(spellId) && !!creature?.isPlayerCharacter?.() && !creature.getHasSpell?.(spellId);
}

/** The chart's view of the creature levelling up. */
export interface ForcePowerChooser {
  classId: number;
  /** Character level after this level-up. */
  totalLevel: number;
  /** The player's own character, not a companion. */
  isPlayer: boolean;
  picksRemaining: number;
  owns(id: number): boolean;
  chosen(id: number): boolean;
}

/** A power the chooser can add now: learnable at this level, prerequisites known or chosen, picks left. */
export function canChooseForcePower(spell: ForcePowerRow, chooser: ForcePowerChooser): boolean {
  if (!isForcePower(spell)) return false;
  if (chooser.owns(spell.id) || chooser.chosen(spell.id)) return false;
  if (!chooser.isPlayer && isPlayerOnlyPower(spell.id)) return false;
  if (chooser.picksRemaining <= 0) return false;
  const level = forcePowerRequiredLevel(spell, chooser.classId);
  if (level === undefined || level > chooser.totalLevel) return false;
  return (spell.prerequisites ?? []).every((id) => chooser.owns(id) || chooser.chosen(id));
}

/** The power's recommendation rank for an alignment (light at 50 and above); 0 when not recommended. */
export function forcePowerRecommendation(spell: ForcePowerRow, goodEvil: number): number {
  const rank = Number(goodEvil >= 50 ? spell.light_recom : spell.dark_recom);
  return Number.isFinite(rank) && rank > 0 ? rank : 0;
}

/**
 * The powers Recommended takes: repeatedly the best-ranked recommended power
 * that can be chosen (a pick can unlock the next tier), until picks run out.
 */
export function recommendedForcePowers<T extends ForcePowerRow>(
  spells: readonly (T | null | undefined)[],
  chooser: ForcePowerChooser,
  goodEvil: number,
): T[] {
  const picked: T[] = [];
  const chosen = new Set<number>();
  const view: ForcePowerChooser = {
    ...chooser,
    get picksRemaining() { return chooser.picksRemaining - picked.length; },
    chosen: (id) => chooser.chosen(id) || chosen.has(id),
  };
  while (view.picksRemaining > 0) {
    let best: T | undefined;
    let bestRank = Infinity;
    for (const spell of spells) {
      if (!spell || !canChooseForcePower(spell, view)) continue;
      const rank = forcePowerRecommendation(spell, goodEvil);
      if (rank > 0 && rank < bestRank) { best = spell; bestRank = rank; }
    }
    if (!best) break;
    picked.push(best);
    chosen.add(best.id);
  }
  return picked;
}
