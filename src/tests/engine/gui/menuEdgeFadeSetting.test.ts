/**
 * Fade menu edges (GUI Options, TSL) is off unless the INI turns it on, and
 * the checkbox writes 1 or 0 back.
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
  INI_MENU_EDGE_FADE, MENU_EDGE_FADE_DEFAULT, getMenuEdgeFade, parseMenuEdgeFade, setMenuEdgeFade,
} from '@engine/gui/menuEdgeFadeSetting';

describe('fade menu edges setting', () => {
  it('is off by default, and for an unset or unreadable value', () => {
    expect(MENU_EDGE_FADE_DEFAULT).toBe(false);
    for (const raw of [undefined, null, '', 'junk']) expect(parseMenuEdgeFade(raw)).toBe(false);
  });

  it('reads 0 as off and anything else as on', () => {
    expect(parseMenuEdgeFade(0)).toBe(false);
    expect(parseMenuEdgeFade('0')).toBe(false);
    expect(parseMenuEdgeFade(1)).toBe(true);
    expect(parseMenuEdgeFade('1')).toBe(true);
  });

  it('round-trips through the INI', () => {
    values.clear();
    expect(getMenuEdgeFade()).toBe(false);
    setMenuEdgeFade(true);
    expect(values.get(INI_MENU_EDGE_FADE)).toBe(1);
    expect(getMenuEdgeFade()).toBe(true);
    setMenuEdgeFade(false);
    expect(getMenuEdgeFade()).toBe(false);
  });
});
