/**
 * Movement-rate resolution — GetWalkRate / WalkRate==7 MOVERATE lookup.
 *
 * World speeds come from `creaturespeed.2da` (WALKRATE / RUNRATE). Appearance
 * `walkdist` / `rundist` / driveanim* are animation pacing only.
 *
 * WalkRate token 7 (DEFAULT) → appearance.MOVERATE → creaturespeed 2DANAME.
 *
 * @file movementRate.ts
 */

export const WALK_RATE_DEFAULT = 7;
export const WALK_RATE_PLAYER = 0;
/** Puppets that belong to the party. */
export const WALK_RATE_VERY_FAST = 6;

/** defaults when appearance drive columns are missing / zero. */
export const DEFAULT_DRIVE_ACCL = 25;
export const DEFAULT_DRIVE_MAX_SPEED = 6;
export const DEFAULT_DRIVE_ANIM_WALK = 2;
export const DEFAULT_DRIVE_ANIM_RUN = 4;

/** A run is never slower than this, even for an immobile creature. */
export const MIN_RUN_RATE = 1;
/** A walk rate this low is no walk at all. */
export const MIN_WALK_RATE = 0.1;

export type CreatureSpeedRow = {
  walkrate?: string | number;
  runrate?: string | number;
  '2daname'?: string;
  twodaname?: string;
  label?: string;
};

export type CreatureSpeedTable = {
  rows: Record<string | number, CreatureSpeedRow> | CreatureSpeedRow[];
};

/**
 * Case-insensitive match of appearance MOVERATE token to creaturespeed.2da
 * 2DANAME / label. Falls back to PLAYER (row 0) then NORM.
 */
export function resolveMoverateRowIndex(
  table: CreatureSpeedTable | undefined,
  moverateToken: string | undefined
): number {
  if(!table?.rows) return WALK_RATE_PLAYER;
  const rows = table.rows as Record<string | number, CreatureSpeedRow>;
  let known = _moverateRows.get(rows);
  if(!known) _moverateRows.set(rows, known = new Map());
  let index = known.get(moverateToken);
  if(index === undefined) known.set(moverateToken, index = findMoverateRowIndex(rows, moverateToken));
  return index;
}

/** Row index by MOVERATE token, per loaded table (every walking creature asks every frame). */
const _moverateRows = new WeakMap<object, Map<string | undefined, number>>();

function findMoverateRowIndex(rows: Record<string | number, CreatureSpeedRow>, moverateToken: string | undefined): number {
  const token = (moverateToken || 'NORM').toUpperCase().trim();
  const aliases: Record<string, string> = {
    WEE_FOLK: 'WEE_FOLK',
    WEEFOLK: 'WEE_FOLK',
  };
  const want = aliases[token] || token;

  for(const key of Object.keys(rows)){
    const row = rows[key];
    if(!row) continue;
    const name = String(row['2daname'] ?? row.twodaname ?? row.label ?? '').toUpperCase().trim();
    if(name === want){
      const idx = parseInt(String(key), 10);
      return Number.isFinite(idx) ? idx : WALK_RATE_PLAYER;
    }
  }

  // Prefer PLAYER then NORM then 0
  for(const fallback of ['PLAYER', 'NORM', 'DEFAULT']){
    for(const key of Object.keys(rows)){
      const row = rows[key];
      const name = String(row?.['2daname'] ?? row?.twodaname ?? '').toUpperCase().trim();
      if(name === fallback){
        const idx = parseInt(String(key), 10);
        if(Number.isFinite(idx)) return idx;
      }
    }
  }
  return WALK_RATE_PLAYER;
}

/**
 * Resolve creaturespeed row index for a creature WalkRate id.
 * WalkRate 7 → appearance MOVERATE lookup.
 */
export function resolveCreatureSpeedRowIndex(
  walkRateId: number,
  moverateToken: string | undefined,
  table: CreatureSpeedTable | undefined
): number {
  const id = walkRateId | 0;
  if(id === WALK_RATE_DEFAULT){
    return resolveMoverateRowIndex(table, moverateToken);
  }
  return id;
}

/** A row's rates as numbers, with the values they were read from (every walking creature asks several times a frame). */
const _rowRates = new WeakMap<object, { walkrate: unknown; runrate: unknown; walk: number; run: number }>();

function rowRates(row: CreatureSpeedRow): { walk: number; run: number } {
  let known = _rowRates.get(row);
  if(!known || known.walkrate !== row.walkrate || known.runrate !== row.runrate){
    known = {
      walkrate: row.walkrate,
      runrate: row.runrate,
      walk: parseFloat(String(row.walkrate)),
      run: parseFloat(String(row.runrate)),
    };
    _rowRates.set(row, known);
  }
  return known;
}

export function getCreatureSpeedRates(
  walkRateId: number,
  moverateToken: string | undefined,
  table: CreatureSpeedTable | undefined,
  fallbackWalk = 1.7,
  fallbackRun = 5.4
): { walk: number; run: number; rowIndex: number } {
  const rowIndex = resolveCreatureSpeedRowIndex(walkRateId, moverateToken, table);
  const rows = table?.rows as Record<string | number, CreatureSpeedRow> | undefined;
  const row = rows?.[rowIndex] ?? rows?.[String(rowIndex)];
  if(!row){
    return { walk: fallbackWalk, run: fallbackRun, rowIndex };
  }
  const { walk, run } = rowRates(row);
  return {
    walk: !Number.isFinite(walk) ? fallbackWalk : walk <= MIN_WALK_RATE ? 0 : walk,
    run: Number.isFinite(run) ? Math.max(MIN_RUN_RATE, run) : fallbackRun,
    rowIndex,
  };
}

type CreatureSpeedRates = Readonly<ReturnType<typeof getCreatureSpeedRates>>;
type RuleSpeed = { walkrate: number; runrate: number; twoDAName: string; label: string };
const _ruleSpeeds = new WeakMap<readonly RuleSpeed[], { table: CreatureSpeedTable; rates: Map<string, CreatureSpeedRates> }>();

/**
 * The same from the speeds the rules were loaded with. Creatures ask several
 * times a frame, so each answer is worked out once for as long as those last.
 */
export function getRuleSpeedRates(speeds: readonly RuleSpeed[], walkRateId: number, moverateToken: string | undefined): CreatureSpeedRates {
  let known = _ruleSpeeds.get(speeds);
  if(!known){
    const rows = speeds.map((s) => ({ walkrate: s.walkrate, runrate: s.runrate, '2daname': s.twoDAName, label: s.label }));
    known = { table: { rows }, rates: new Map() };
    _ruleSpeeds.set(speeds, known);
  }
  const key = `${walkRateId}|${moverateToken ?? ''}`;
  let rates = known.rates.get(key);
  if(!rates){
    rates = getCreatureSpeedRates(walkRateId, moverateToken, known.table);
    known.rates.set(key, rates);
  }
  return rates;
}

/** Coalesce zero/NaN appearance drive fields to defaults. */
export function coalesceDriveAccl(value: number): number {
  return value > 0 && Number.isFinite(value) ? value : DEFAULT_DRIVE_ACCL;
}

export function coalesceDriveMaxSpeed(value: number): number {
  return value > 0 && Number.isFinite(value) ? value : DEFAULT_DRIVE_MAX_SPEED;
}

export function coalesceDriveAnimWalk(value: number): number {
  return value > 0 && Number.isFinite(value) ? value : DEFAULT_DRIVE_ANIM_WALK;
}

export function coalesceDriveAnimRun(value: number): number {
  return value > 0 && Number.isFinite(value) ? value : DEFAULT_DRIVE_ANIM_RUN;
}
