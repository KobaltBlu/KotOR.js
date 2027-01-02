import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import type * as PanelWidths from '@apps/forge/spell-builder/panelWidths';

const KEY = 'forge.spellTools.panelWidths';
let kept: Record<string, string>;
/** As it is when Forge has just been opened. */
function open(): typeof PanelWidths {
  let fresh!: typeof PanelWidths;
  jest.isolateModules(() => { fresh = jest.requireActual<typeof PanelWidths>('@apps/forge/spell-builder/panelWidths'); });
  return fresh;
}

describe('the widths of the panels beside the stage', () => {
  beforeEach(() => {
    kept = {};
    Object.assign(globalThis, { window: { localStorage: { getItem: (key: string) => kept[key] ?? null, setItem: (key: string, value: string) => { kept[key] = value; } } } });
  });

  test('are kept for the next time', () => {
    const first = open();
    expect([first.panelWidth('list'), first.panelWidth('details')]).toEqual([300, 340]);
    first.setPanelWidth('details', 421.4);
    first.keepPanelWidths();
    const second = open();
    expect([second.panelWidth('list'), second.panelWidth('details')]).toEqual([300, 421]);
  });

  test.each(['not json', 'null', '{"list":"wide","details":-4}'])('are the usual ones when what was kept is %s', (text) => {
    kept[KEY] = text;
    const { panelWidth } = open();
    expect([panelWidth('list'), panelWidth('details')]).toEqual([300, 340]);
  });

  test('leave room for the stage, and never less than a panel needs', () => {
    const { mostWidth, panelWidth, setPanelWidth } = open();
    setPanelWidth('list', 900, mostWidth('list', 1350, 340));
    expect(panelWidth('list')).toBe(650);
    setPanelWidth('list', 20);
    expect(panelWidth('list')).toBe(200);
    expect(mostWidth('details', 500, 200)).toBe(240);
  });

  test('tell whoever shows them, until they stop listening', () => {
    const { onPanelWidths, setPanelWidth } = open();
    const listener = jest.fn();
    const stop = onPanelWidths(listener);
    setPanelWidth('list', 250);
    stop();
    setPanelWidth('list', 260);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
