/**
 * Skip Intro (GUI Options) is off unless the INI turns it on, and the
 * checkbox writes 1 or 0 back. skip-intro in the URL wins, without being saved.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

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
  INI_SKIP_INTRO, SKIP_INTRO_DEFAULT, getSkipIntro, parseSkipIntro, setSkipIntro, shouldSkipIntro, skipIntroFromUrl,
} from '@engine/runtime/skipIntroOption';

describe('skip-intro in the URL', () => {
  const at = (search: string) => { (globalThis as any).location = { search }; };
  afterEach(() => { delete (globalThis as any).location; });

  it('reads the flag with or without a value, and says nothing when absent', () => {
    for (const search of ['?key=tsl&skip-intro', '?skip-intro=1', '?skip-intro=true']) expect(skipIntroFromUrl(search)).toBe(true);
    for (const search of ['?skip-intro=0', '?skip-intro=false']) expect(skipIntroFromUrl(search)).toBe(false);
    expect(skipIntroFromUrl('?key=tsl')).toBeUndefined();
    expect(skipIntroFromUrl('')).toBeUndefined();
  });

  it('overrides the option either way and leaves it alone', () => {
    setSkipIntro(false);
    at('?key=kotor&skip-intro');
    expect(shouldSkipIntro()).toBe(true);
    expect(getSkipIntro()).toBe(false);
    expect(values.get(INI_SKIP_INTRO)).toBe(0);

    setSkipIntro(true);
    at('?key=kotor&skip-intro=0');
    expect(shouldSkipIntro()).toBe(false);
    expect(values.get(INI_SKIP_INTRO)).toBe(1);
  });

  it('follows the option when the flag is gone', () => {
    at('?key=kotor');
    setSkipIntro(true);
    expect(shouldSkipIntro()).toBe(true);
    setSkipIntro(false);
    expect(shouldSkipIntro()).toBe(false);
  });
});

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
