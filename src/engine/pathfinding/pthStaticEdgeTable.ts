import type { Area } from "@engine/module/area/Area";

/**
 * Storage for precomputed PTH static-blocked bits (see pthEdgeClear.ts).
 * Kept separate so invalidateStaticBlockerGrid can clear without importing
 * staticWalkBlockers (avoids a circular module graph).
 *
 * @file pthStaticEdgeTable.ts
 */

export type PTHStaticEdgeTable = Map<string, boolean>;

/** One table per width of walker: a wide one may not fit where a narrow one does. */
const _tables = new WeakMap<Area, Map<number, PTHStaticEdgeTable>>();

export function getPthStaticEdgeTable(area: Area, personalSpace: number): PTHStaticEdgeTable | undefined {
  return _tables.get(area)?.get(personalSpace);
}

export function setPthStaticEdgeTable(area: Area, personalSpace: number, table: PTHStaticEdgeTable): void {
  let tables = _tables.get(area);
  if(!tables){
    tables = new Map();
    _tables.set(area, tables);
  }
  tables.set(personalSpace, table);
}

/** Drop precomputed PTH static bits (doors / placeables changed). */
export function invalidatePthStaticEdgeTable(area: Area | undefined): void {
  if(!area) return;
  _tables.delete(area);
}
