import { beforeEach, describe, expect, it } from '@jest/globals';
import { ownContents } from '@engine/multiplayer/hero/ownLocker';
import { GameState } from '@engine/runtime/GameState';

const box = (tag: string): any => ({ getTag: () => tag });
const enter = (filename: string) => { (GameState as any).module = { filename }; };
const things: any[] = [{ tag: 'robe' }];

describe('a locker with things of each player\'s own', () => {
  beforeEach(() => enter('END_M01AA'));

  it('is the one in the first room', () => {
    const locker = { area: 'end_m01aa', things };
    expect(ownContents(locker, box('End_Locker01'))).toBe(things);
    expect(ownContents(locker, box('end_locker02'))).toBeUndefined();
    enter('tar_m02aa');
    expect(ownContents(locker, box('end_locker01'))).toBeUndefined();
  });

  it('is the one in the cells, once the party was captured', () => {
    enter('LEV_M40AA');
    expect(ownContents({ area: 'lev_m40aa', things }, box('lev40_ptylocker'))).toBe(things);
    expect(ownContents({ area: 'end_m01aa', things }, box('lev40_ptylocker'))).toBeUndefined();
  });

  it('holds the same for everyone when a player has none of their own', () => {
    expect(ownContents(undefined, box('end_locker01'))).toBeUndefined();
  });
});
