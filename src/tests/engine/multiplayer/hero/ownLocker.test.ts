import { beforeEach, describe, expect, it } from '@jest/globals';
import { ownContents } from '@engine/multiplayer/hero/ownLocker';
import { GameState } from '@engine/runtime/GameState';

const box = (tag: string): any => ({ getTag: () => tag });
const enter = (filename: string) => { (GameState as any).module = { filename }; };
const sword: any[] = [{ tag: 'sword' }];
const robe: any[] = [{ tag: 'robe' }];
const lockers = [{ area: 'end_m01aa', tag: 'end_locker01', things: sword }, { area: 'lev_m40aa', tag: 'lev40_ptylocker', things: robe }];

describe('a container with things of each player\'s own', () => {
  beforeEach(() => enter('END_M01AA'));

  it('is known by its area and its tag', () => {
    expect(ownContents(lockers, box('End_Locker01'))).toBe(sword);
    expect(ownContents(lockers, box('end_locker02'))).toBeUndefined();
    enter('LEV_M40AA');
    expect(ownContents(lockers, box('lev40_ptylocker'))).toBe(robe);
    expect(ownContents(lockers, box('end_locker01'))).toBeUndefined();
  });

  it('holds the same for everyone when a player has none of their own', () => {
    expect(ownContents([], box('end_locker01'))).toBeUndefined();
    expect(ownContents(undefined, box('end_locker01'))).toBeUndefined();
  });
});
