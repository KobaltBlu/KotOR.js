/**
 * ItemProperty field defaults when a template row omits Useable / UsesPerDay.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    SWRuleSet: { itemPropsDef: {}, costTables: {} },
    TwoDAManager: { datatables: new Map() },
    TLKManager: { GetStringById: () => ({ Value: '' }) },
  },
}));

import { ItemProperty } from '@engine/items/ItemProperty';

/** A template row holding only the given fields. */
function row(fields: Record<string, number>){
  return {
    RootNode: {
      hasField: (label: string) => label in fields,
      getFieldByLabel: (label: string) => ({ getValue: () => fields[label] }),
    },
  };
}

function load(fields: Record<string, number>): ItemProperty {
  const prop = Object.create(ItemProperty.prototype) as ItemProperty;
  prop.template = row(fields);
  prop.item = { upgrades: 0 };
  prop.initProperties();
  return prop;
}

describe('ItemProperty Useable / UsesPerDay defaults', () => {
  it('treats a CastSpell row without Useable as useable (stock medpac)', () => {
    // Stock medpac: PropertyName 10, Subtype 64, CostTable 3, CostValue 1, no Useable/UsesPerDay.
    const prop = load({ PropertyName: 10, Subtype: 64, CostTable: 3, CostValue: 1 });
    expect(prop.useable).toBe(1);
    expect(prop.usesPerDay).toBe(255);
    expect(prop.isUseable()).toBe(true);
  });

  it('defaults Useable to 1 for every active property type', () => {
    for(const active of [10, 37, 46, 53]){
      expect(load({ PropertyName: active }).useable).toBe(1);
    }
  });

  it('defaults Useable to 0 for passive property types', () => {
    for(const passive of [1, 11, 59]){
      const prop = load({ PropertyName: passive });
      expect(prop.useable).toBe(0);
      expect(prop.usesPerDay).toBe(255);
    }
  });

  it('fills in the daily uses a power is sold with, and readies it', () => {
    const uses = [8, 9, 10, 11, 12, 6].map((CostValue) =>
      load({ PropertyName: 10, CostValue, Useable: 0, UsesPerDay: 255 }));
    expect(uses.map((prop) => prop.usesPerDay)).toEqual([1, 2, 3, 4, 5, 255]);
    expect(uses.every((prop) => prop.useable === 1)).toBe(true);
    expect(load({ PropertyName: 37, CostValue: 8, Useable: 0, UsesPerDay: 255 }).useable).toBe(0);
  });

  it('is worth nothing on the first row of its cost table', () => {
    const worth = (costTable: number, row: Record<string, string>) => {
      const prop = load({ PropertyName: 1, CostTable: costTable, CostValue: 0 });
      prop.costTableDefinition = { rows: [row, { value: '4', amount: '4', label: '4' }] };
      return prop.getValue();
    };
    expect(worth(1, { value: '0' })).toBe(0);
    expect(worth(4, { label: 'Random', numdice: '****', die: '****' })).toBe(0);
    expect(worth(6, { amount: '****' })).toBe(0);
  });

  it('keeps explicit values from the row', () => {
    const prop = load({ PropertyName: 10, Useable: 0, UsesPerDay: 3 });
    expect(prop.useable).toBe(0);
    expect(prop.usesPerDay).toBe(3);
    expect(prop.isUseable()).toBe(false);
  });
});
