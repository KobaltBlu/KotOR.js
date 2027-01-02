import type { TwoDAObject } from "@core/resource/TwoDAObject";

export const BLANK = '****';

export interface PowerField {
  column: string;
  label: string;
  kind: 'number' | 'choice' | 'text' | 'check';
  /** What it can be. A choice without these offers what the table has already. */
  choices?: Record<string, string>;
  about?: string;
}

/** The parts of a power's row worth changing by hand. The names and the powers it needs are apart. */
export const POWER_FIELDS: Record<'Casting' | 'Looks' | 'Learning', PowerField[]> = {
  Casting: [
    { column: 'forcepoints', label: 'Force points', kind: 'number' },
    { column: 'goodevil', label: 'Side', kind: 'choice', choices: { '-': 'Universal', G: 'Light', E: 'Dark' } },
    { column: 'range', label: 'Range', kind: 'choice', choices: { P: 'Oneself', T: 'Touch', S: 'Short', M: 'Medium', L: 'Long' } },
    { column: 'hostilesetting', label: 'Hostile', kind: 'check' },
    { column: 'conjtime', label: 'Conjuring (ms)', kind: 'number' },
    { column: 'casttime', label: 'Casting (ms)', kind: 'number' },
    { column: 'impactscript', label: 'Script', kind: 'text', about: 'Run when the power lands' },
  ],
  Looks: [
    { column: 'castanim', label: 'Animation', kind: 'choice' },
    { column: 'casthandvisual', label: 'Glow on the hand', kind: 'text' },
    { column: 'castsound', label: 'Sound', kind: 'text' },
    { column: 'iconresref', label: 'Icon', kind: 'text' },
    { column: 'proj', label: 'Projectile', kind: 'check' },
    { column: 'projmodel', label: 'Its model', kind: 'text' },
    { column: 'projtype', label: 'Its path', kind: 'choice' },
    { column: 'projspwnpoint', label: 'It starts at', kind: 'choice' },
  ],
  Learning: [
    { column: 'guardian', label: 'Guardian', kind: 'number' },
    { column: 'consular', label: 'Consular', kind: 'number' },
    { column: 'sentinel', label: 'Sentinel', kind: 'number' },
    { column: 'weapmstr', label: 'Weapon Master', kind: 'number' },
    { column: 'jedimaster', label: 'Jedi Master', kind: 'number' },
    { column: 'watchman', label: 'Watchman', kind: 'number' },
    { column: 'marauder', label: 'Marauder', kind: 'number' },
    { column: 'sithlord', label: 'Sith Lord', kind: 'number' },
    { column: 'assassin', label: 'Assassin', kind: 'number' },
  ],
};

/** The most powers one can need. */
export const MOST_NEEDED = 5;

type Cells = Record<string, string>;

export const cellOf = (table: TwoDAObject, row: number, column: string): string => {
  const cell = String(table.rows[row]?.[column] ?? BLANK);
  return cell === BLANK ? '' : cell;
};

/** Everything a column holds, once each. */
export function valuesIn(table: TwoDAObject, column: string): string[] {
  const values = new Set(Object.keys(table.rows).map((row) => cellOf(table, Number(row), column)));
  values.delete('');
  return [...values].sort();
}

/** The powers one needs before it can be learned. */
export const neededPowers = (cell: string): number[] => cell.split(/[_:]/).filter(Boolean).map(Number).filter(Number.isInteger);

export function setCells(table: TwoDAObject, row: number, cells: Cells): void {
  for (const [column, value] of Object.entries(cells)) {
    if (table.columns.includes(column)) table.rows[row][column] = value.trim() || BLANK;
  }
}

/** The columns of the level-up chart. A power has a place in one of them. */
export const FAMILIES = ['forcehostile', 'forcefriendly', 'forcepassive'];

/** The first place in a column of the level-up chart that no power has. */
export function freePlace(table: TwoDAObject, family: string): number {
  return Math.max(-1, ...valuesIn(table, family).map(Number).filter(Number.isFinite)) + 1;
}

/**
 * Add a power that begins as a copy of another's row. It goes last, since
 * saved games know powers by their row. Returns its row.
 */
export function addPower(table: TwoDAObject, like: number, cells: Cells): number {
  const row = table.RowCount;
  const copied = table.rows[like];
  if (!copied) throw new Error(`There is no power in row ${like}.`);
  table.rows[row] = { ...copied, __index: row, __rowlabel: String(row) };
  table.RowCount++;
  table.CellCount = table.ColumnCount * table.RowCount;
  // One of its own on the chart, or it could not be picked there.
  const family = FAMILIES.find((each) => cellOf(table, like, each)) ?? FAMILIES[0];
  setCells(table, row, {
    ...Object.fromEntries(FAMILIES.map((each) => [each, each === family ? String(freePlace(table, family)) : ''])),
    forcepriority: '0', dark_recom: '', light_recom: '', usertype: '1', pips: '1', prerequisites: '', masterspell: '',
    ...cells,
  });
  return row;
}

export function rowOfLabel(table: TwoDAObject, label: string): number {
  return Number(Object.keys(table.rows).find((row) => cellOf(table, Number(row), 'label').toUpperCase() === label) ?? -1);
}
