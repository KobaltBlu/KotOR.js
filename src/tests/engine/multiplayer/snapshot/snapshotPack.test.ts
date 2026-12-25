import { describe, expect, it } from '@jest/globals';
import { packFiles, unpackFiles } from '@engine/multiplayer/snapshot/snapshotPack';

describe('snapshotPack', () => {
  it('returns the same files', () => {
    const files = new Map([['SAVEGAME.sav', new Uint8Array(100000).fill(7)], ['savenfo.res', new Uint8Array([1, 2])]]);
    expect(unpackFiles(packFiles(files))).toEqual(files);
  });

  it.each(['../evil.exe', 'a/b.res', 'C:\\x', '..', 'a..b', ''])('refuses the file name %p', (name) => {
    const packed = packFiles(new Map([[name, new Uint8Array(1)]]));
    expect(() => unpackFiles(packed)).toThrow();
  });
});
