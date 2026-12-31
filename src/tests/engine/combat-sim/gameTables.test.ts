/**
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, test } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { TLKManager } from '@core/managers/TLKManager';
import { TwoDAManager } from '@core/managers/TwoDAManager';
import { TLKObject } from '@core/resource/TLKObject';
import { TwoDAObject } from '@core/resource/TwoDAObject';
import { SWRuleSet } from '@engine/rules/SWRuleSet';
import { GameTables } from '@engine/combat-sim/GameTables';

function table(columns: string[], labels: string[]): TwoDAObject {
  const made = new TwoDAObject();
  made.columns = ['__index', '__rowlabel', ...columns];
  made.ColumnCount = columns.length;
  made.RowCount = labels.length;
  made.CellCount = columns.length * labels.length;
  labels.forEach((label, i) => {
    made.rows[i] = { __index: i, __rowlabel: String(i), ...Object.fromEntries(columns.map((column) => [column, column === 'label' ? label : '****'])) };
  });
  return made;
}
const powers = (...labels: string[]) => table(['label', 'impactscript'], labels);
const labels = () => SWRuleSet.spells.map((spell) => spell.label);

const before = { ruleSet: GameState.SWRuleSet, tables: GameState.TwoDAManager, text: TLKManager.TLKObject, strings: TLKManager.TLKStrings, powers: TwoDAManager.datatables.get('spells') };

beforeEach(() => {
  GameState.SWRuleSet = SWRuleSet;
  GameState.TwoDAManager = TwoDAManager;
  TwoDAManager.datatables.set('spells', powers('FORCE_CURE'));
  SWRuleSet.loadSpells();
});
afterEach(() => {
  GameState.SWRuleSet = before.ruleSet;
  GameState.TwoDAManager = before.tables;
  TLKManager.TLKObject = before.text;
  TLKManager.TLKStrings = before.strings;
  if (before.powers) TwoDAManager.datatables.set('spells', before.powers);
  else TwoDAManager.datatables.delete('spells');
});

describe('a project’s tables', () => {
  test('are used until the game’s own are put back', () => {
    const own = TwoDAManager.datatables.get('spells');
    const [text, strings] = [TLKManager.TLKObject, TLKManager.TLKStrings];
    const words = new TLKObject();
    words.updateString(words.appendString(), { Value: 'Storm' });

    const tables = new GameTables();
    tables.lay({ powers: powers('FORCE_CURE', 'FORCE_MINE').toExportBuffer(), text: words.toExportBuffer() });
    expect(labels()).toEqual(['FORCE_CURE', 'FORCE_MINE']);
    expect(TLKManager.GetStringById(0).Value).toBe('Storm');

    tables.lay({ powers: powers('A', 'B', 'C').toExportBuffer() });
    expect(labels()).toEqual(['A', 'B', 'C']);
    expect(TLKManager.TLKObject).toBe(text);

    tables.restore();
    expect(labels()).toEqual(['FORCE_CURE']);
    expect(TwoDAManager.datatables.get('spells')).toBe(own);
    expect(TLKManager.TLKStrings).toBe(strings);
  });

  test('have effects of their own', () => {
    const game = TwoDAManager.datatables.get('visualeffects');
    const own = table(['label', 'imp_impact_node'], ['VFX_A']);
    TwoDAManager.datatables.set('visualeffects', own);
    const shown = () => Object.values(TwoDAManager.datatables.get('visualeffects').rows).map((row: any) => row.label);
    try {
      const tables = new GameTables();
      tables.lay({ effects: table(['label', 'imp_impact_node'], ['VFX_A', 'VFX_MINE']).toExportBuffer() });
      expect(shown()).toEqual(['VFX_A', 'VFX_MINE']);
      tables.lay({ powers: powers('A').toExportBuffer() });
      expect(shown()).toEqual(['VFX_A']);
      expect(() => tables.lay({ effects: powers('A').toExportBuffer() })).toThrow('not a table of effects');
      tables.restore();
      expect(TwoDAManager.datatables.get('visualeffects')).toBe(own);
    } finally {
      if (game) TwoDAManager.datatables.set('visualeffects', game);
      else TwoDAManager.datatables.delete('visualeffects');
    }
  });

  test('change nothing when there are none, or when one is not a table of powers', () => {
    const { spells } = SWRuleSet;
    const tables = new GameTables();
    tables.lay({});
    expect(() => tables.lay({ powers: table(['label'], ['X']).toExportBuffer() })).toThrow('not a table of powers');
    tables.restore();
    expect(SWRuleSet.spells).toBe(spells);
  });
});
