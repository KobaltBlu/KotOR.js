/**
 * Party experience rules: how much of an award a creature keeps (npc.2da
 * PercentXP), the Mentor bonus, and the catch-up an NPC gets when it becomes
 * available or spawns into the party.
 */

/** Creatures that never receive party experience. */
const NO_EXPERIENCE_TAGS = new Set(['204_b4d4', 'remote']);

/** npc.2da row that scales every creature's experience. */
export const GENERAL_XP_ROW_TAG = 'GAME_XP_General';

/** The Mentor feat (TSL): a companion who has it raises the party's experience. */
export const FEAT_MENTOR = 202;

/** A PercentXP cell as a whole percentage, or undefined when the row or cell is missing or unreadable. */
export function readPercentXP(row: { percentxp?: unknown } | undefined | null): number | undefined {
  if(!row) return undefined;
  const raw = row.percentxp;
  if(raw === undefined || raw === null || raw === '' || raw === '****') return undefined;
  const n = Math.trunc(Number(raw));
  return Number.isFinite(n) ? n : undefined;
}

/**
 * The share of an award a creature keeps: its party slot's PercentXP (when it
 * is a spawned party NPC) times the general row's. Some creatures get none.
 */
export function experienceMultiplier(tag: string, npcPercent: number | undefined, generalPercent: number | undefined): number {
  if(NO_EXPERIENCE_TAGS.has(String(tag ?? '').toLowerCase())) return 0;
  const own = npcPercent === undefined ? 1 : npcPercent / 100;
  const general = generalPercent === undefined ? 1 : generalPercent / 100;
  return own * general;
}

/** The experience a creature actually receives from an award. */
export function scaledExperience(amount: number, multiplier: number): number {
  if(!(multiplier > 0)) return 0;
  return Math.ceil(amount * multiplier);
}

/** Total experience the level ladder gives for reaching `level` (1000 more per level). */
function levelLadderExperience(level: number): number {
  const l = Math.max(0, Math.floor(level));
  return 1000 * l * (l - 1) / 2;
}

/**
 * Experience awarded to an NPC when it is made available: its share of the
 * party pool, or what its level is worth beyond that share when that is more.
 */
export function availableCatchUp(pool: number, npcPercent: number | undefined, level: number): number {
  const share = npcPercent ? npcPercent / 100 : 1;
  const target = Math.trunc(share * pool);
  const ladder = levelLadderExperience(level);
  return ladder > target ? ladder - target : target;
}

/**
 * K1 gives no experience to an NPC made available. It notes what the NPC's
 * level is worth beyond its share of the pool, which spawning in then adds on
 * top of the share.
 */
export function joiningExperience(pool: number, npcPercent: number | undefined, level: number): number {
  const share = npcPercent ? npcPercent / 100 : 1;
  return Math.max(0, levelLadderExperience(level) - Math.trunc(share * pool));
}

/**
 * Experience awarded to an NPC as it spawns into the party, so it holds its
 * share of the party pool (0 when it already does). The award is later
 * scaled by the NPC's share, landing it on the pool share. Joining experience
 * does not count towards the share.
 */
export function spawnCatchUp(pool: number, npcPercent: number | undefined, experience: number, joiningXP = 0): number {
  const share = npcPercent ? npcPercent / 100 : 1;
  experience -= joiningXP;
  if(experience >= Math.trunc(pool * share)) return 0;
  const percent = npcPercent || 100;
  return pool - Math.trunc((experience / percent) * 100);
}

/** The Mentor bonus rate for the mentor's level. */
export function mentorBonusRate(level: number): number {
  if(level <= 0) return 0;
  if(level <= 6) return 0.03;
  if(level <= 12) return 0.05;
  return 0.07;
}
