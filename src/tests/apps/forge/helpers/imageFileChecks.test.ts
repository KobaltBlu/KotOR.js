import { describe, expect, test } from '@jest/globals';
import { assertWholeTga, assertWholeTpc } from '@apps/forge/helpers/imageFileChecks';

const tga = { FileType: 2, width: 4, height: 4, bitsPerPixel: 32, pixelDataOffset: 18 };
const tpc = { dataSize: 8, width: 4, height: 4, encoding: 2 };

describe('texture checks', () => {
  test('accept a whole file', () => {
    expect(() => assertWholeTga(tga, 18 + 64)).not.toThrow();
    expect(() => assertWholeTpc(tpc, 128 + 8)).not.toThrow();
    expect(() => assertWholeTpc({ ...tpc, dataSize: 0, encoding: 4 }, 128 + 64)).not.toThrow();
  });

  test('refuse one cut short, with no size, or of an unknown kind', () => {
    expect(() => assertWholeTga(tga, 81)).toThrow('damaged');
    expect(() => assertWholeTga({ ...tga, width: 0 }, 999)).toThrow('damaged');
    expect(() => assertWholeTga({ ...tga, bitsPerPixel: 16 }, 999)).toThrow('damaged');
    expect(() => assertWholeTpc(tpc, 135)).toThrow('damaged');
    expect(() => assertWholeTpc({ ...tpc, dataSize: 0, encoding: 99 }, 999)).toThrow('damaged');
  });

  test('say what to do with a compressed TGA', () => {
    expect(() => assertWholeTga({ ...tga, FileType: 10 }, 999)).toThrow('Save it uncompressed');
  });
});
