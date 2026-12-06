/**
 * Skip Intro (GUI Options) is off unless the INI turns it on, and the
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
  INI_SKIP_INTRO, SKIP_INTRO_DEFAULT, getSkipIntro, parseSkipIntro, setSkipIntro,
} from '@engine/runtime/skipIntroSetting';

describe('skip intro setting', () => {
  it('plays the intro by default, and for an unset or unreadable value', () => {
    expect(SKIP_INTRO_DEFAULT).toBe(false);
    for (const raw of [undefined, null, '', 'junk']) expect(parseSkipIntro(raw)).toBe(false);
  });

  it('reads 0 as off and anything else as on', () => {
    expect(parseSkipIntro(0)).toBe(false);
    expect(parseSkipIntro('0')).toBe(false);
    expect(parseSkipIntro(1)).toBe(true);
    expect(parseSkipIntro('1')).toBe(true);
  });

  it('round-trips through the INI', () => {
    values.clear();
    expect(getSkipIntro()).toBe(false);
    setSkipIntro(true);
    expect(values.get(INI_SKIP_INTRO)).toBe(1);
    expect(getSkipIntro()).toBe(true);
    setSkipIntro(false);
    expect(getSkipIntro()).toBe(false);
  });
});
