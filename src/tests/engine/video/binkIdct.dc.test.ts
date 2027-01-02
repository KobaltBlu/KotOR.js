import { describe, expect, test } from '@jest/globals';
import { idctAdd, idctAddDC } from '@engine/video/binkIdct';

describe('idctAddDC', () => {
  test('matches the full transform for a block with only a DC term, wrapping included', () => {
    for (const dc of [0, 1, 127, 128, 129, -127, -128, -129, 5000, -5000, 65400, -65400, 300000]) {
      const full = Uint8Array.from({ length: 16 * 10 }, (_, i) => (i * 37) & 0xFF);
      const quick = full.slice();
      const block = new Int32Array(64);
      block[0] = dc;
      idctAdd(full, 16, block, 5);
      idctAddDC(quick, 16, dc, 5);
      expect(quick).toEqual(full);
    }
  });
});
