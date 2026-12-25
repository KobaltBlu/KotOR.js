import { describe, expect, test } from '@jest/globals';
import { mergeEditorMenus, ownMenuItems } from '@apps/forge/helpers/editorMenus';

const labels = (items: any[]) => items.map((item) => (item.separator ? '-' : item.label));
const main = () => [
  { label: 'File', children: [{ id: 'forge.file.save', label: 'Save' }, { separator: true }, { id: 'forge.file.closeEditor', label: 'Close' }] },
  { label: 'Edit', children: [{ label: 'Undo' }, { label: 'Redo' }, { separator: true }, { id: 'forge.edit.searchInFiles', label: 'Search' }] },
  { label: 'View', children: [{ label: 'Start Page' }] },
  { label: 'Help', children: [{ label: 'Guide' }] },
];

describe('an editor\'s menus in the main menu', () => {
  test('what the main menu has is left out, with its lines', () => {
    expect(labels(ownMenuItems([{ label: 'Save' }, { label: 'Save As…' }, { separator: true }, { label: 'Export' }]))).toEqual(['Export']);
    expect(ownMenuItems([{ label: 'Undo' }, { separator: true }, { label: 'Redo' }])).toEqual([]);
    expect(labels(ownMenuItems([{ label: 'A' }, { separator: true }, { label: 'Undo' }, { separator: true }, { label: 'B' }]))).toEqual(['A', '-', 'B']);
  });

  test('items join the menu of the same name, others come before Help', () => {
    const merged = mergeEditorMenus(main(), [
      { label: 'File', children: [{ label: 'Save' }, { label: 'Import CSV...' }] },
      { label: 'Edit', children: [{ label: 'Undo' }, { label: 'Add Row' }] },
      { label: 'View', children: [{ label: 'Zoom In' }] },
      { label: 'Layer', children: [{ label: 'New Layer' }] },
    ]);
    expect(labels(merged)).toEqual(['File', 'Edit', 'View', 'Layer', 'Help']);
    expect(labels(merged[0].children!)).toEqual(['Save', '-', 'Import CSV...', '-', 'Close']);
    expect(labels(merged[1].children!)).toEqual(['Undo', 'Redo', '-', 'Add Row', '-', 'Search']);
    expect(labels(merged[2].children!)).toEqual(['Zoom In', '-', 'Start Page']);
  });

  test('an editor with nothing of its own changes nothing', () => {
    expect(mergeEditorMenus(main(), [{ label: 'File', children: [{ label: 'Save' }] }])).toEqual(main());
  });
});
