import { entriesOfGame, withEntriesOfGame } from '@apps/forge/settings/forgeSessionSettings';

describe('what is remembered for each game', () => {
  const k1 = { type: 'a', game: 'KOTOR' };
  const tsl = { type: 'b', game: 'TSL' };
  const old = { type: 'c' };

  test('only the tabs of the running game, and untagged ones, are restored', () => {
    expect(entriesOfGame([k1, tsl, old], 'TSL')).toEqual([tsl, old]);
    expect(entriesOfGame(undefined, 'TSL')).toEqual([]);
  });

  test('saving one game keeps the tabs of the other', () => {
    expect(withEntriesOfGame([k1, tsl, old], [{ type: 'd' }], 'TSL')).toEqual([k1, { type: 'd', game: 'TSL' }]);
    expect(withEntriesOfGame([k1, tsl], [], 'KOTOR')).toEqual([tsl]);
  });
});
