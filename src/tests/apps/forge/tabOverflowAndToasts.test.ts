/**
 * @jest-environment node
 *
 * The tab strip lists tabs scrolled out of sight under its overflow button,
 * and a saved blueprint tells the module editor how many objects it reached.
 */
import { describe, expect, it } from '@jest/globals';
import { tabsOutOfView } from '@apps/forge/components/tabs/TabManager';
import { blueprintPropagatedToast } from '@apps/forge/components/tabs/tab-module-editor/ModuleEditorToasts';

describe('tabsOutOfView', () => {
  const strip = { left: 0, right: 300 };

  it('finds tabs cut off at either end', () => {
    const items = [
      { left: -60, right: 50 },
      { left: 50, right: 160 },
      { left: 160, right: 270 },
      { left: 270, right: 380 },
    ];
    expect(tabsOutOfView(strip, items)).toEqual([0, 3]);
  });

  it('keeps tabs touching the edges, allowing for sub-pixel layout', () => {
    expect(tabsOutOfView(strip, [{ left: -0.5, right: 110 }, { left: 190, right: 300.5 }])).toEqual([]);
  });
});

describe('blueprintPropagatedToast', () => {
  it('names the blueprint and counts the objects it reached', () => {
    expect(blueprintPropagatedToast('door_bp', 'utd', 3)).toEqual({
      title: 'Blueprint Updated',
      detail: 'door_bp.utd: changes applied to 3 placed objects',
    });
    expect(blueprintPropagatedToast('door_bp', 'utd', 1).detail).toBe('door_bp.utd: changes applied to 1 placed object');
  });
});
