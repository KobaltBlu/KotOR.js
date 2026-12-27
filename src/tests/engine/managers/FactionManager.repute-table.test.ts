/**
 * repute.2da: rows and columns are factions by position, and what one faction
 * thinks of another says nothing about the other way round.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { FactionManager } from '@engine/managers/FactionManager';
import { SWFaction } from '@engine/rules/SWFaction';
import { GameState } from '@engine/runtime/GameState';
import { TwoDAManager } from '@core/managers/TwoDAManager';

const LABELS = ['Player', 'Hostile_1', 'Friendly_1', 'Hostile_2', 'Friendly_2', 'Neutral', 'Insane', 'ptat_Tuskan', 'glb_xor'];
// The first nine rows of the games' table; the Player has no column, and Xor's is spelled gbl_xor.
const CELLS = [
  '0 100 0 100 50 0 0 100',
  '100 0 0 0 50 0 50 0',
  '0 100 0 0 50 0 0 100',
  '0 0 100 0 50 0 50 0',
  '0 0 0 100 50 0 0 0',
  '50 50 50 50 100 50 50 50',
  '0 0 0 0 50 0 0 0',
  '50 0 50 0 50 0 100 0',
  '0 100 0 0 50 0 0 100',
];
const COLUMNS = ['__rowlabel', 'label', 'hostile_1', 'friendly_1', 'hostile_2', 'friendly_2', 'neutral', 'insane', 'ptat_tuskan', 'gbl_xor'];

function table(cells = CELLS){
  const rows: any = {};
  cells.forEach((line, i) => {
    rows[i] = { __index: i, __rowlabel: String(i), label: LABELS[i] };
    line.split(' ').forEach((value, j) => { rows[i][COLUMNS[j + 2]] = value; });
  });
  return { RowCount: cells.length, columns: COLUMNS, rows };
}
const think = (a: number, b: number) => FactionManager.factions.get(a)!.getReputation(b);

describe.each(['rules', 'table'])('FactionManager.Load2DA from the %s', (source) => {
  const load = (cells?: string[]) => {
    const repute = table(cells);
    (GameState as any).SWRuleSet = source === 'rules'
      ? { factions: Object.values(repute.rows).map((row) => SWFaction.From2DA(row, repute.columns)) }
      : undefined;
    TwoDAManager.datatables.set('repute', repute as any);
    jest.spyOn(console, 'log').mockImplementation(() => {});
    FactionManager.Load2DA();
  };

  it('goes by the column position, not its heading', () => {
    load();
    expect([think(0, 8), think(8, 0), think(8, 8), think(2, 8)]).toEqual([100, 100, 100, 100]);
  });

  it('keeps each direction apart', () => {
    load();
    expect([think(1, 7), think(7, 1)]).toEqual([50, 50]);
    expect([think(1, 3), think(3, 1)]).toEqual([0, 0]);
    // Tuskan row changed on its own: Hostile_1 does not follow.
    const cells = CELLS.slice();
    cells[7] = '20 0 50 0 50 0 100 0';
    load(cells);
    expect([think(1, 7), think(7, 1)]).toEqual([50, 20]);
    FactionManager.factions.get(7)!.setReputation(1, 90);
    expect(think(1, 7)).toBe(50);
  });

  it('shares only the Player faction, by its own row', () => {
    load();
    expect([think(0, 1), think(1, 0)]).toEqual([0, 0]);
    FactionManager.factions.get(1)!.setReputation(0, 50);
    expect(think(0, 1)).toBe(50);
  });

  it('a row ends at its first blank cell, and the rest are friendly', () => {
    const cells = CELLS.slice();
    cells[4] = '0 150 **** 0 0 0 0 0';
    load(cells);
    expect([1, 2, 3, 4, 5].map((n) => think(4, n))).toEqual([0, 100, 100, 100, 100]);
  });
});
