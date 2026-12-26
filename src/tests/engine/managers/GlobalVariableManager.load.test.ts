/**
 * Loading a save starts every global from nothing, and keeps the variables of
 * globalcat.2da the save does not know, in the table's order.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it } from '@jest/globals';
import '@engine/module';
import { GlobalVariableManager as GVM } from '@engine/managers/GlobalVariableManager';
import EngineLocation from '@engine/runtime/EngineLocation';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import { TwoDAManager } from '@core/managers/TwoDAManager';

describe('GlobalVariableManager on load', () => {
  beforeEach(() => {
    GVM.Globals.Boolean = new Map([['dan_open', { name: 'DAN_OPEN', value: true }]]);
    GVM.Globals.Number = new Map([['k_star_map', { name: 'K_STAR_MAP', value: 30 }]]);
    GVM.Globals.String = new Map([['title', { name: 'TITLE', value: 'Jedi' }]]);
    GVM.Globals.Location = new Map([['camp', { name: 'CAMP', value: new EngineLocation(1, 2, 3, 0, 1, 0) }]]);
    GVM.Catalog = [{ name: 'DAN_OPEN', type: 'Boolean' }, { name: 'K_STAR_MAP', type: 'Number' }];
  });

  it('clears every kind of value', () => {
    GVM.ClearValues();
    expect(GVM.Globals.Boolean.get('dan_open')?.value).toBe(false);
    expect(GVM.Globals.Number.get('k_star_map')?.value).toBe(0);
    expect(GVM.Globals.String.get('title')?.value).toBe('');
    expect(GVM.Globals.Location.get('camp')?.value.position.x).toBe(0);
  });

  it('adds only names the table lacks, after its own', () => {
    GVM.addToCatalog('k_star_map', 'Number');
    GVM.addToCatalog('MOD_COUNT', 'Number');
    GVM.addToCatalog('DAN_OPEN', 'Number');
    expect(GVM.Catalog.map((e) => `${e.type} ${e.name}`)).toEqual([
      'Boolean DAN_OPEN', 'Number K_STAR_MAP', 'Number MOD_COUNT', 'Number DAN_OPEN',
    ]);
  });
});

describe('GlobalVariableManager from globalcat.2da', () => {
  const read = (game: GameEngineType, rows: [string, string][]) => {
    const { GameKey } = GameState as any;
    const table = TwoDAManager.datatables.get('globalcat');
    (GameState as any).GameKey = game;
    TwoDAManager.datatables.set('globalcat', { RowCount: rows.length, rows: rows.map(([name, type]) => ({ name, type })) } as any);
    GVM.Init();
    (GameState as any).GameKey = GameKey;
    TwoDAManager.datatables.set('globalcat', table);
  };

  it('takes the first of a repeated name, reads types in any case and leaves out long names', () => {
    read(GameEngineType.KOTOR, [
      ['DAN_OPEN', 'boolean'], ['dan_open', 'Number'], ['x'.repeat(21), 'NUMBER'], ['x'.repeat(22), 'Number'],
    ]);
    expect([...GVM.Globals.Boolean.keys()]).toEqual(['dan_open']);
    expect([...GVM.Globals.Number.keys()]).toEqual(['x'.repeat(21)]);
  });

  it.each([[GameEngineType.KOTOR, 500], [GameEngineType.TSL, 1000]])('game %s holds %s numbers', (game, limit) => {
    read(game, Array.from({ length: 1200 }, (_, i): [string, string] => [`n${i}`, 'Number']));
    expect(GVM.Globals.Number.size).toBe(limit);
  });
});
