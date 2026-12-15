/**
 * The level of the swoop upgrade fitted in a slot, as SWMG_GetSwoopUpgrade
 * reports it (TSL).
 *
 * The party keeps a swoopupgrade.2da row per slot (engine, accelerator,
 * frame). The race scripts want the upgrade's "level" from that row, not the
 * row itself, and get 0 when the slot is empty or the row can't be read.
 * Row 0 is the table's empty entry (level 0).
 *
 * @file swoopUpgradeLevel.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export interface SwoopUpgradeTable {
  getRowByIndex(index: number): Record<string, unknown> | undefined;
}

export function swoopUpgradeLevel(
  slot: number,
  rows: readonly number[],
  table: SwoopUpgradeTable | undefined,
): number {
  if(!Number.isInteger(slot) || slot < 0 || slot >= rows.length) return 0;
  const row = rows[slot];
  if(!Number.isInteger(row) || row < 0 || !table) return 0;
  const level = parseInt(String(table.getRowByIndex(row)?.level ?? ''), 10);
  return Number.isFinite(level) ? level : 0;
}
