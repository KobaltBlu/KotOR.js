/**
 * Force power level-up rules: which powers a Jedi class may learn at a
 * character level (the class's level column in spells.2da), how powers fall
 * into the three-slot chart rows (their place on the force menu), and which
 * powers are recommended (light_recom / dark_recom by alignment).
 */
import { takeRecommended } from "@engine/rules/recommendedPicks";

export type SpellSubRadialFields = {
  forcehostile?: number;
  forcefriendly?: number;
  forcepassive?: number;
  forcepriority?: number;
};

/** What the chart reads from a spells.2da row (TalentSpell). */
export interface ForcePowerRow extends SpellSubRadialFields {
  id: number;
  label?: string;
  /** 1 = force power. */
  userType: number;
  prerequisites: number[];
  /** Powers that also have to be known first. */
  masterspells?: number[];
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
 * Place of a power on the force menu: thousands for the family (3 friendly,
 * 2 passive, 1 hostile), then the slot, then the tier (forcepriority) as the
 * last digit. -1 when the power has no place.
 */
export function encodeSpellSubRadial(spell: SpellSubRadialFields): number {
  const priority =
    Number.isFinite(spell.forcepriority as number) && (spell.forcepriority as number) >= 0
      ? (spell.forcepriority as number) | 0
      : 0;

  if (Number.isFinite(spell.forcefriendly as number) && (spell.forcefriendly as number) >= 0) {
    return ((spell.forcefriendly as number) * 5 + 1500) * 2 + priority;
  }
  if (Number.isFinite(spell.forcehostile as number) && (spell.forcehostile as number) >= 0) {
    return ((spell.forcehostile as number) * 5 + 500) * 2 + priority;
  }
  if (Number.isFinite(spell.forcepassive as number) && (spell.forcepassive as number) >= 0) {
    return ((spell.forcepassive as number) * 5 + 1000) * 2 + priority;
  }
  return -1;
}

/**
 * The chart rows: a first tier and the second and third tiers of the same
 * family and slot. Friendly rows come first, then passive, then hostile, each
 * by slot. With `classId` (TSL) the rows a class can't learn are left out.
 */
export function buildForcePowerChart<T extends ForcePowerRow>(
  spells: readonly (T | null | undefined)[],
  classId?: number,
): T[][] {
  const byPlace = new Map<number, T>();
  for (const power of spells.filter(isForcePower) as T[]) {
    const place = encodeSpellSubRadial(power);
    if (place >= 0 && !byPlace.has(place)) byPlace.set(place, power);
  }
  const family = (place: number) => Math.floor(place / 1000);
  const heads = [...byPlace.keys()]
    .filter((place) => place % 10 === 0)
    .filter((place) => classId === undefined || forcePowerRequiredLevel(byPlace.get(place)!, classId) !== undefined)
    .sort((a, b) => family(b) - family(a) || a - b);
  return heads.map((place) =>
    [place, place + 1, place + 2].map((tier) => byPlace.get(tier)).filter((power): power is T => !!power));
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
  /** Whether a power known before this level-up counts as a prerequisite; `owns` when left out. */
  countsAsKnown?(id: number): boolean;
}

/** Whether every power this one builds on is known or chosen. */
export function forcePowerPrerequisitesMet(spell: ForcePowerRow, chooser: ForcePowerChooser): boolean {
  const known = (id: number) => (chooser.countsAsKnown ? chooser.countsAsKnown(id) : chooser.owns(id));
  return [...(spell.prerequisites ?? []), ...(spell.masterspells ?? [])]
    .every((id) => known(id) || chooser.chosen(id));
}

/** A power the chooser can add now: learnable at this level, prerequisites known or chosen, picks left. */
export function canChooseForcePower(spell: ForcePowerRow, chooser: ForcePowerChooser): boolean {
  if (!isForcePower(spell)) return false;
  if (chooser.owns(spell.id) || chooser.chosen(spell.id)) return false;
  if (!chooser.isPlayer && isPlayerOnlyPower(spell.id)) return false;
  if (chooser.picksRemaining <= 0) return false;
  const level = forcePowerRequiredLevel(spell, chooser.classId);
  if (level === undefined || level > chooser.totalLevel) return false;
  return forcePowerPrerequisitesMet(spell, chooser);
}

/** The power's recommendation rank for an alignment (dark at 40 and below); 0 when not recommended. */
export function forcePowerRecommendation(spell: ForcePowerRow, goodEvil: number): number {
  const rank = Number(goodEvil > 40 ? spell.light_recom : spell.dark_recom);
  return Number.isFinite(rank) && rank > 0 ? rank : 0;
}

/** The powers recommended for an alignment, each rank tried once; a pick can unlock a later rank's power. */
export function recommendedForcePowers<T extends ForcePowerRow>(
  spells: readonly (T | null | undefined)[],
  chooser: ForcePowerChooser,
  goodEvil: number,
): T[] {
  const picked: T[] = [];
  const view: ForcePowerChooser = {
    ...chooser,
    get picksRemaining() { return chooser.picksRemaining - picked.length; },
    chosen: (id) => chooser.chosen(id) || picked.some((power) => power.id === id),
  };
  const rows = spells
    .filter((spell): spell is T => !!spell && (spell.userType === 1 || spell.userType === 5))
    .map((spell) => ({ id: spell.id, rank: forcePowerRecommendation(spell, goodEvil) }));
  takeRecommended(rows, chooser.picksRemaining, spells.length, (id) => {
    const spell = spells.find((s) => s?.id === id);
    if (!spell || !canChooseForcePower(spell, view)) return false;
    picked.push(spell);
    return true;
  });
  return picked;
}
