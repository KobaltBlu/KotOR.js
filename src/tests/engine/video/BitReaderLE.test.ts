import { describe, expect, test } from '@jest/globals';
import { BitReaderLE } from '@engine/video/BitReaderLE';
import { bink_tree_bits, bink_tree_lens } from '@engine/video/binkData';
import { getVLC } from '@engine/video/vlc';

/** Fixed pseudo-random bytes, so a failure repeats. */
function bytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  let seed = 0x1234567;
  for (let i = 0; i < length; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    out[i] = seed >>> 16;
  }
  return out;
}

/** The value one bit at a time, lowest bit first. */
function slowRead(buf: Uint8Array, pos: number, n: number): number {
  let v = 0;
  for (let i = 0; i < n; i++) v += ((buf[(pos + i) >> 3] >> ((pos + i) & 7)) & 1) * 2 ** i;
  return v;
}

describe('BitReaderLE', () => {
  test('reads every width from every bit position, up to the last bit', () => {
    const buf = bytes(13);
    const total = buf.length * 8;
    for (let n = 1; n <= 32; n++) {
      for (let pos = 0; pos + n <= total; pos++) {
        const br = new BitReaderLE(buf, pos);
        expect(br.readBits(n)).toBe(slowRead(buf, pos, n));
        expect(br.getBitPos()).toBe(pos + n);
      }
    }
  });

  test('readBit matches readBits(1)', () => {
    const buf = bytes(9);
    const br = new BitReaderLE(buf);
    for (let pos = 0; pos < 72; pos++) expect(br.readBit()).toBe(slowRead(buf, pos, 1));
    expect(() => br.readBit()).toThrow(RangeError);
  });

  test('throws past the end without moving', () => {
    const br = new BitReaderLE(bytes(8), 0, 20);
    br.skipBits(15);
    expect(() => br.readBits(6)).toThrow(RangeError);
    expect(br.getBitPos()).toBe(15);
    expect(br.readBits(5)).toBe(slowRead(bytes(8), 15, 5));
  });

  test('reads a packet that starts at an odd byte of its buffer', () => {
    const whole = bytes(16);
    const br = new BitReaderLE(whole.subarray(3));
    expect(br.readBits(11)).toBe(slowRead(whole, 24, 11));
    expect(br.readBits(32)).toBe(slowRead(whole, 35, 32));
  });
});

describe('getVLC', () => {
  test('decodes every code of every tree, with other bits after it or at the very end', () => {
    for (let tree = 0; tree < 16; tree++) {
      for (let sym = 0; sym < 16; sym++) {
        const len = bink_tree_lens[tree][sym];
        const code = bink_tree_bits[tree][sym];
        for (const after of [0, 0xFFFF]) {
          const bits = code | (after << len);
          const br = new BitReaderLE(new Uint8Array([bits, bits >> 8, bits >> 16, 0, 0]));
          expect(getVLC(br, tree)).toBe(sym);
          expect(br.getBitPos()).toBe(len);
        }
        const last = new BitReaderLE(new Uint8Array([code << (8 - len)]), 8 - len);
        expect(getVLC(last, tree)).toBe(sym);
        expect(last.bitsLeft()).toBe(0);
      }
    }
  });

  test('throws when the code runs past the end', () => {
    expect(() => getVLC(new BitReaderLE(new Uint8Array([0]), 8), 0)).toThrow(RangeError);
    expect(() => getVLC(new BitReaderLE(new Uint8Array([0xFF]), 5), 13)).toThrow(RangeError);
  });

  test('the codes of each tree leave no gaps', () => {
    for (const lens of bink_tree_lens) {
      expect(lens.reduce((sum, len) => sum + 2 ** -len, 0)).toBe(1);
    }
  });
});
