/**
 * Sharp Text (GUI Options) is off unless the INI turns it on, and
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
  INI_SHARP_TEXT, SHARP_TEXT_DEFAULT, getSharpText, parseSharpText, setSharpText,
} from '@engine/gui/sharpTextOption';

describe('sharp text setting', () => {
  it('is off by default, and for an unset or unreadable value', () => {
    expect(SHARP_TEXT_DEFAULT).toBe(false);
    for (const raw of [undefined, null, '', 'junk']) expect(parseSharpText(raw)).toBe(false);
  });

  it('reads 0 as off and anything else as on', () => {
    expect(parseSharpText(0)).toBe(false);
    expect(parseSharpText('0')).toBe(false);
    expect(parseSharpText(1)).toBe(true);
    expect(parseSharpText('1')).toBe(true);
  });

  it('round-trips through the INI', () => {
    values.clear();
    expect(getSharpText()).toBe(false);
    setSharpText(true);
    expect(values.get(INI_SHARP_TEXT)).toBe(1);
    expect(getSharpText()).toBe(true);
    setSharpText(false);
    expect(getSharpText()).toBe(false);
  });
});
