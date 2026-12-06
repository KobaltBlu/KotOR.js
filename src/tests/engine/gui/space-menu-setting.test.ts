/**
 * Space menus (GUI Options) is on unless the INI turns it off, and the
 * checkbox writes 1 or 0 back.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const values = new Map<string, unknown>();
jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    iniConfig: {
      getProperty: (key: string) => values.get(key),
      setProperty: (key: string, value: unknown) => { values.set(key, value); },
    },
  },
}));

import {
  INI_SPACE_MENUS, SPACE_MENUS_DEFAULT, getSpaceMenus, parseSpaceMenus, setSpaceMenus,
} from '@engine/gui/spaceMenuSetting';

describe('space menus setting', () => {
  it('is on by default, and for an unset or unreadable value', () => {
    expect(SPACE_MENUS_DEFAULT).toBe(true);
    for (const raw of [undefined, null, '', 'junk']) expect(parseSpaceMenus(raw)).toBe(true);
  });

  it('reads 0 as off and anything else as on', () => {
    expect(parseSpaceMenus(0)).toBe(false);
    expect(parseSpaceMenus('0')).toBe(false);
    expect(parseSpaceMenus(1)).toBe(true);
    expect(parseSpaceMenus('1')).toBe(true);
  });

  it('round-trips through the INI', () => {
    values.clear();
    expect(getSpaceMenus()).toBe(true);
    setSpaceMenus(false);
    expect(values.get(INI_SPACE_MENUS)).toBe(0);
    expect(getSpaceMenus()).toBe(false);
    setSpaceMenus(true);
    expect(getSpaceMenus()).toBe(true);
  });
});
