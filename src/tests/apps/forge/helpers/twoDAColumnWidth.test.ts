import { describe, expect, jest, test } from '@jest/globals';

jest.mock('@apps/forge/dlg/dlgLocString', () => ({ forgeTlkLookup: () => undefined }));

import { twoDAColumnWidth } from '@apps/forge/helpers/twoDAColumnWidth';

describe('table column width', () => {
  const table = { rows: { 0: { label: 'P_Bastila_Armor_01', a: '1' }, 1: { label: null, a: undefined } } } as any;

  test('fits the longest cell', () => {
    expect(twoDAColumnWidth(table, 'label')).toBeGreaterThanOrEqual('P_Bastila_Armor_01'.length * 7);
  });

  test('fits the name of a column with short cells', () => {
    expect(twoDAColumnWidth(table, 'a')).toBe(60);
    expect(twoDAColumnWidth(table, 'preciserangedamage')).toBeGreaterThan(18 * 7);
  });
});
