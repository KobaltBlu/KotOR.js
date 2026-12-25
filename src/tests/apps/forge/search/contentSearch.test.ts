import { describe, expect, jest, test } from '@jest/globals';

// The readers alone: the whole engine needs a page to load.
jest.mock('@apps/forge/KotOR', () => ({
  ...(jest.requireActual('@core/resource/GFFObject') as object),
  ...(jest.requireActual('@core/resource/TwoDAObject') as object),
  ...(jest.requireActual('@core/enums/resource/GFFDataType') as object),
}));

import { isSearchable, searchContent } from '@apps/forge/search/contentSearch';
import { CExoLocString } from '@core/resource/CExoLocString';
import { GFFObject } from '@core/resource/GFFObject';
import { GFFStruct } from '@core/resource/GFFStruct';
import { TwoDAObject } from '@core/resource/TwoDAObject';

const text = (value: string) => new TextEncoder().encode(value);

function creature(): Uint8Array {
  const gff = new GFFObject();
  gff.FileType = 'UTC ';
  const root = gff.RootNode;
  gff.addRESREF(root, 'TemplateResRef', 'n_guard');
  gff.addCExoString(root, 'Tag', 'n_guard_captain');
  gff.addCExoLocString(root, 'FirstName', new CExoLocString().addSubString('Captain of the Guard', 0));
  const item = new GFFStruct(0);
  gff.addList(root, 'ItemList', [item]);
  gff.addRESREF(item, 'InventoryRes', 'g_w_blstrpstl01');
  return gff.getExportBuffer();
}

describe('searchContent', () => {
  test('finds text in a script by line, in any case unless asked', () => {
    const script = text('void main(){\r\n  CreateObject(1, "N_Guard", l);\r\n}\r\n');
    expect(searchContent('a.nss', script, { text: 'n_guard' })).toEqual([
      { where: 'line 2', text: 'CreateObject(1, "N_Guard", l);', line: 2 },
    ]);
    expect(searchContent('a.nss', script, { text: 'n_guard', matchCase: true })).toEqual([]);
  });

  test('finds values in a blueprint, inside lists too, with their place', () => {
    expect(searchContent('a.utc', creature(), { text: 'guard' }).map((hit) => hit.where))
      .toEqual(['TemplateResRef', 'Tag', 'FirstName']);
    expect(searchContent('a.utc', creature(), { text: 'G_W_BLSTRPSTL01', wholeName: true }))
      .toEqual([{ where: 'ItemList[0].InventoryRes', text: 'g_w_blstrpstl01' }]);
  });

  test('a whole name does not match a longer one', () => {
    expect(searchContent('a.utc', creature(), { text: 'n_guard', wholeName: true }).map((hit) => hit.where))
      .toEqual(['TemplateResRef']);
  });

  test('characters that mean something in a pattern are taken as typed', () => {
    expect(searchContent('a.txt', text('cost (50%)\ncost 50'), { text: '(50%)' })).toHaveLength(1);
  });

  test('finds table cells by row and column', () => {
    const table = new TwoDAObject();
    table.columns = ['__rowlabel', 'label', 'modeltype'];
    table.rows = {
      0: { __index: 0, __rowlabel: '0', label: 'Bantha', modeltype: 'F' },
      1: { __index: 1, __rowlabel: '7', label: 'Rancor', modeltype: 'L' },
    };
    table.ColumnCount = 2;
    table.RowCount = 2;
    table.CellCount = 4;
    expect(searchContent('appearance.2da', table.toExportBuffer(), { text: 'rancor' }))
      .toEqual([{ where: 'row 7, label', text: 'Rancor' }]);
  });

  test('finds the textures a model names', () => {
    const model = text('\0\0\x01plc_crate01\0\0\0plc_crate012\0');
    expect(searchContent('m.mdl', model, { text: 'plc_crate01', wholeName: true })).toHaveLength(1);
    expect(searchContent('m.mdl', model, { text: 'plc_crate0', wholeName: true })).toEqual([]);
  });

  test('a damaged file has no hits, and pictures are not looked into', () => {
    expect(searchContent('a.utc', text('n_guard is not a GFF'), { text: 'n_guard' })).toEqual([]);
    expect(isSearchable('a.tpc')).toBe(false);
    expect(isSearchable('A.UTC')).toBe(true);
  });
});
