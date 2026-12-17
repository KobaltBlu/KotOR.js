/**
 * @jest-environment node
 *
 * Telling KotOR and TSL apart from chitin.key. The KEY files here are built in
 * the test with only the resources each case needs; no game data is used.
 */
import { describe, expect, test } from '@jest/globals';
import { detectGameFromKey, detectGameInFolder, kotorGameFromKey, otherKotorGame } from '@core/filesystem/gameDetection';
import { buildKey, DLG, k1Markers, NCS, TDA, tslMarkers, UTC } from './keyFixture';


const filler: [string, number][] = [['p_bastilla', UTC], ['appearance', TDA], ['k_ai_master', NCS], ['global', TDA]];

describe('detectGameFromKey', () => {
  test('a KotOR key', () => {
    expect(detectGameFromKey(buildKey([...filler, ...k1Markers]))).toEqual({ game: 'kotor', hits: 5 });
  });

  test('a TSL key', () => {
    expect(detectGameFromKey(buildKey([...tslMarkers, ...filler]))).toEqual({ game: 'tsl', hits: 5 });
  });

  test('two markers are enough (a release missing some)', () => {
    expect(detectGameFromKey(buildKey([...filler, k1Markers[0], k1Markers[4]]))).toEqual({ game: 'kotor', hits: 2 });
  });

  test('one marker is not', () => {
    expect(detectGameFromKey(buildKey([...filler, tslMarkers[0]])).game).toBe('unsure');
  });

  test('resref letter case does not matter', () => {
    expect(detectGameFromKey(buildKey([['KREIA', DLG], ['Atton', DLG]])).game).toBe('tsl');
  });

  test('the type has to match too', () => {
    // "kreia" as a creature template and "influence" as a script are not markers.
    expect(detectGameFromKey(buildKey([['kreia', UTC], ['influence', NCS], ...filler])).game).toBe('neither');
  });

  test('markers from both games: unsure, never a confident answer', () => {
    expect(detectGameFromKey(buildKey([...k1Markers, ...tslMarkers])).game).toBe('unsure');
  });

  test('another BioWare game: neither', () => {
    expect(detectGameFromKey(buildKey(filler)).game).toBe('neither');
  });

  test('not a KEY file', () => {
    expect(detectGameFromKey(buildKey(k1Markers, 'BIFFV1  ')).game).toBe('unreadable');
    expect(detectGameFromKey(new Uint8Array(0)).game).toBe('unreadable');
  });

  test('a key table cut short', () => {
    const whole = buildKey([...filler, ...k1Markers]);
    expect(detectGameFromKey(whole.subarray(0, whole.length - 10)).game).toBe('unreadable');
  });

  test('a view into a larger buffer', () => {
    const key = buildKey(tslMarkers);
    const padded = new Uint8Array(key.length + 16);
    padded.set(key, 16);
    expect(detectGameFromKey(padded.subarray(16)).game).toBe('tsl');
  });
});

describe('detectGameInFolder', () => {
  const folder = (files: Record<string, Uint8Array>) => ({
    async *values(){
      for(const name of Object.keys(files)) yield { kind: 'file' as const, name };
    },
    async getFileHandle(name: string){
      return { getFile: async () => new Blob([files[name] as BlobPart]) };
    },
  });

  test('reads chitin.key in any letter case', async () => {
    expect((await detectGameInFolder(folder({ 'CHITIN.KEY': buildKey(k1Markers) }))).game).toBe('kotor');
  });

  test('no chitin.key, or a failed read, is unreadable', async () => {
    expect((await detectGameInFolder(folder({ 'dialog.tlk': new Uint8Array(4) }))).game).toBe('unreadable');
    const broken = { async *values(){ yield { kind: 'file' as const, name: 'chitin.key' }; }, getFileHandle: async () => { throw new Error('gone'); } };
    expect((await detectGameInFolder(broken)).game).toBe('unreadable');
  });
});

test('game keys', () => {
  expect(kotorGameFromKey('TSL')).toBe('tsl');
  expect(kotorGameFromKey('kotor')).toBe('kotor');
  expect(kotorGameFromKey(undefined)).toBe('kotor');
  expect(otherKotorGame('kotor')).toBe('tsl');
});
