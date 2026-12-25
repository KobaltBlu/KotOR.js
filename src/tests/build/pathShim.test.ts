import { describe, expect, test } from '@jest/globals';

// The pages' `path` module (webpack/common.js); tests themselves run on Node's.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const path = require('../../../webpack/shims/path.js');

describe('path in the pages', () => {
  test('takes Windows disk paths apart', () => {
    expect(path.basename('C:\\games\\modules\\danm13.rim')).toBe('danm13.rim');
    expect(path.basename('C:\\games\\danm13.rim', '.rim')).toBe('danm13');
    expect(path.dirname('C:\\games\\modules\\danm13.rim')).toBe('C:\\games\\modules');
    expect(path.dirname('C:\\games\\mod/scripts/a.nss')).toBe('C:\\games\\mod/scripts');
    expect(path.dirname('C:\\danm13.rim')).toBe('C:\\');
    expect(path.dirname('C:\\games\\')).toBe('C:\\');
    expect(path.parse('C:\\games\\danm13.rim')).toEqual({
      root: 'C:\\', dir: 'C:\\games', base: 'danm13.rim', ext: '.rim', name: 'danm13',
    });
  });

  test('takes network paths apart', () => {
    expect(path.basename('\\\\server\\mods\\a.utc')).toBe('a.utc');
    expect(path.dirname('\\\\server\\mods\\a.utc')).toBe('\\\\server\\mods');
  });

  test('joins and splits game paths as before', () => {
    expect(path.join('C:\\games\\mod', 'scripts/a.nss')).toBe('C:\\games\\mod/scripts/a.nss');
    expect(path.dirname('Saves/000002 - Game1/SAVEGAME.sav')).toBe('Saves/000002 - Game1');
    expect(path.parse('Override/n_bith.utc')).toEqual({
      root: '', dir: 'Override', base: 'n_bith.utc', ext: '.utc', name: 'n_bith',
    });
    // A backslash is part of a name outside Windows.
    expect(path.basename('/mods/odd\\name.utc')).toBe('odd\\name.utc');
  });
});
