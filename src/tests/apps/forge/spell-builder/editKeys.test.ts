import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { onEditKey, type EditKeys } from '@apps/forge/spell-builder/editKeys';

const keys = {
  removeSelected: jest.fn(() => true), duplicateSelected: jest.fn(() => true), copySelected: jest.fn(() => true),
  paste: jest.fn(() => true), deselect: jest.fn(() => true), playOrPause: jest.fn(() => true),
} satisfies EditKeys;
const called = () => Object.entries(keys).filter(([, each]) => each.mock.calls.length).map(([name]) => name);

/** An element that is in everything `isIn` names. */
class Place {
  constructor(readonly tagName: string, readonly isIn: string[] = []){}
  closest(selectors: string): Place | null { return selectors.split(', ').some((each) => this.isIn.includes(each)) ? this : null; }
}
const TAB = '.tab-spell-builder';
const places: Record<string, Place> = {
  body: new Place('BODY'),
  files: new Place('DIV'),
  find: new Place('INPUT', [TAB, 'input']),
  mute: new Place('BUTTON', [TAB, 'button']),
  part: new Place('BUTTON', [TAB, 'button', '.part-list__name']),
  menu: new Place('BUTTON', [TAB, 'button', '.forge-dropdown']),
};
let isDialogOpen = false;
Object.assign(globalThis, {
  Element: Place,
  document: { body: places.body, querySelector: () => (isDialogOpen ? {} : null) },
  window: { getSelection: () => ({ toString: () => '' }) },
});

/** Press a key on an element. Returns whether the browser's own doing was stopped. */
function press(on: string, key: string, how: Partial<KeyboardEvent> = {}): boolean {
  const e = { key, target: places[on], defaultPrevented: false, preventDefault(){ this.defaultPrevented = true; }, ...how };
  onEditKey(e as unknown as KeyboardEvent, keys);
  return e.defaultPrevented;
}

describe('the keys of the spell tools', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    isDialogOpen = false;
  });

  test.each([
    ['Delete', {}, 'removeSelected'], ['Backspace', {}, 'removeSelected'], ['Escape', {}, 'deselect'], [' ', {}, 'playOrPause'],
    ['d', { ctrlKey: true }, 'duplicateSelected'], ['D', { ctrlKey: true }, 'duplicateSelected'], ['c', { metaKey: true }, 'copySelected'], ['v', { ctrlKey: true }, 'paste'],
  ])('%j %j does %s on a part and when nothing has the keys', (key, how, what) => {
    for (const on of ['part', 'body']) {
      jest.clearAllMocks();
      expect(press(on, key, how)).toBe(true);
      expect(called()).toEqual([what]);
    }
  });

  test.each(['find', 'files', 'menu'])('leaves the keys of %s alone', (on) => {
    for (const key of ['Delete', 'Escape', ' ']) expect(press(on, key)).toBe(false);
    for (const key of ['d', 'c', 'v']) expect(press(on, key, { ctrlKey: true })).toBe(false);
    expect(called()).toEqual([]);
  });

  test('leaves Space to a button that does something, and every key to a dialog', () => {
    expect(press('mute', ' ')).toBe(false);
    isDialogOpen = true;
    expect(press('body', 'Delete')).toBe(false);
    expect(called()).toEqual([]);
  });

  test('plays or pauses once while Space is held', () => {
    press('part', ' ');
    expect(press('part', ' ', { repeat: true })).toBe(true);
    expect(keys.playOrPause).toHaveBeenCalledTimes(1);
  });
});
