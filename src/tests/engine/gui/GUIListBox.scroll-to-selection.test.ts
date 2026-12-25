/**
 * A list with rows of different heights opens on its selected row. Both games
 * select the newest line of a message log, so the log opens at the end.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/gui/GUIControl', () => ({ GUIControl: class {} }));
jest.mock('@engine/loaders', () => ({ TextureLoader: {} }));

import { GUIListBox } from '@engine/gui/GUIListBox';

/** A freshly filled list in a 100px box. */
function list(heights: number[], selected: number){
  const lb = Object.create(GUIListBox.prototype) as any;
  lb.children = heights.map(() => ({ widget: { visible: true } }));
  lb.selectionIndex = selected;
  lb.topVisibleIndex = 0;
  lb.bottomVisibleIndex = 0;
  lb.padding = 0;
  lb.bitFlags = { layoutDirty: true, autoScrollToSelection: true };
  lb.getViewportInnerHeight = () => 100;
  lb.getViewportWidth = () => 200;
  lb.placeItem = () => {};
  lb.organizeUnequal(heights);
  return lb;
}

describe('list box opening on its selected row', () => {
  const heights = [20, 40, 20, 40, 20, 40, 20, 40];

  it('scrolls a fresh list to a selection below the first page', () => {
    const lb = list(heights, 7);
    expect([lb.topVisibleIndex, lb.bottomVisibleIndex]).toEqual([5, 7]);
  });

  it('stays at the top when the selected row already fits', () => {
    const lb = list(heights, 2);
    expect([lb.topVisibleIndex, lb.bottomVisibleIndex]).toEqual([0, 2]);
  });

  it('keeps the selection in view when the list is laid out again', () => {
    const lb = list(heights, 7);
    lb.bitFlags.layoutDirty = true;
    lb.organizeUnequal(heights);
    expect([lb.topVisibleIndex, lb.bottomVisibleIndex]).toEqual([5, 7]);
  });

  it('leaves the page alone once the player has scrolled', () => {
    const lb = list(heights, 7);
    lb.topVisibleIndex = 1;
    lb.bitFlags.autoScrollToSelection = false;
    lb.bitFlags.layoutDirty = true;
    lb.organizeUnequal(heights);
    expect(lb.topVisibleIndex).toBe(1);
  });
});
