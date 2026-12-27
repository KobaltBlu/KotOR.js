/**
 * @jest-environment node
 *
 * Texture settings: switches written as numbers or words, edges, and letter
 * corner lists with and without a count.
 */
import { describe, expect, it } from '@jest/globals';
import { TXITexType } from '@core/enums/graphics/txi/TXITexType';
import { TXI } from '@core/resource/TXI';

describe('TXI settings', () => {
  it('reads true and false as well as 1 and 0', () => {
    const on = new TXI('mipmap TRUE\nfilter true\ndecal true\nisbumpmap true\ncube true');
    expect([on.mipMap, on.filter, on.decal, on.isbumpmap]).toEqual([1, 1, 1, true]);
    expect(on.textureType).toBe(TXITexType.ENVMAP);
    const off = new TXI('mipmap false\nfilter 0\ndecal False\nisbumpmap 0\ncube 0');
    expect([off.mipMap, off.filter, off.decal, off.isbumpmap]).toEqual([0, 0, 0, false]);
    expect(off.textureType).toBe(TXITexType.DIFFUSE);
  });

  it('builds smaller copies, smooths and repeats unless told otherwise', () => {
    const plain = new TXI('');
    expect([plain.mipMap, plain.filter, plain.clamp]).toEqual([1, 1, 0]);
    expect(new TXI('clamp 3').clamp).toBe(3);
  });

  it('reads letter corners with a count, or up to endlist', () => {
    for (const [first, last] of [[' 2', ''], ['', 'endlist\n']]) {
      const txi = new TXI(`upperleftcoords${first}\n0.1 0.2 0\n0.3 0.4 0\n${last}lowerrightcoords${first}\n0.5 0.6 0\n0.7 0.8 0\n${last}fontheight 0.16`);
      expect(txi.upperleftcoords).toEqual([{ x: 0.1, y: 0.2, z: 0 }, { x: 0.3, y: 0.4, z: 0 }]);
      expect(txi.lowerrightcoords).toEqual([{ x: 0.5, y: 0.6, z: 0 }, { x: 0.7, y: 0.8, z: 0 }]);
      expect(txi.fontheight).toBe(0.16);
    }
  });
});
