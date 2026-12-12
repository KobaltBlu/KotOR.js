/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { Endians } from '@core/enums/resource/Endians';
import { BinaryReader } from '@core/binary/BinaryReader';
import { BinaryWriter } from '@core/binary/BinaryWriter';

const out = (w: BinaryWriter) => Array.from(w.buffer);

describe('BinaryWriter', () => {
  describe('buffer and length', () => {
    it('starts empty', () => {
      const w = new BinaryWriter();
      expect(w.buffer.length).toBe(0);
      expect(w.length).toBe(0);
      expect(w.tell()).toBe(0);
    });

    it('grows as data is appended and buffer is exactly the written bytes', () => {
      const w = new BinaryWriter(new Uint8Array(0));
      w.writeUInt32(1);
      expect(w.buffer.length).toBe(4);
      w.writeUInt16(2);
      expect(w.buffer.length).toBe(6);
      expect(w.length).toBe(6);
      expect(w.tell()).toBe(6);
      expect(w.buffer.buffer.byteLength).toBe(6);
    });

    it('keeps writing correctly after buffer has been read mid-way', () => {
      const w = new BinaryWriter();
      w.writeUInt8(1);
      expect(out(w)).toEqual([1]);
      w.writeUInt8(2);
      w.writeUInt16(0x0403);
      expect(out(w)).toEqual([1, 2, 3, 4]);
    });

    it('writes into a buffer passed to the constructor, in place', () => {
      const target = new Uint8Array(6);
      const w = new BinaryWriter(target);
      expect(w.length).toBe(6);
      w.writeUInt16(0xBBAA);
      w.writeUInt32(0x01020304);
      expect(w.buffer).toBe(target);
      expect(Array.from(target)).toEqual([0xAA, 0xBB, 4, 3, 2, 1]);
    });

    it('grows past a preallocated buffer, keeping its contents', () => {
      const w = new BinaryWriter(new Uint8Array([7, 7]));
      w.seek(2);
      w.writeUInt8(8);
      expect(out(w)).toEqual([7, 7, 8]);
    });

    it('writes into a view without touching the parent outside it', () => {
      const parent = new Uint8Array(8).fill(0xEE);
      const w = new BinaryWriter(parent.subarray(2, 6));
      w.writeUInt32(0x04030201);
      expect(Array.from(parent)).toEqual([0xEE, 0xEE, 1, 2, 3, 4, 0xEE, 0xEE]);
    });

    it('the buffer setter replaces the contents', () => {
      const w = new BinaryWriter();
      w.writeUInt32(5);
      w.buffer = new Uint8Array([9, 8]);
      expect(w.length).toBe(2);
      expect(out(w)).toEqual([9, 8]);
    });

    it('dispose empties the writer', () => {
      const w = new BinaryWriter();
      w.writeUInt32(1);
      w.dispose();
      expect(w.length).toBe(0);
      expect(w.tell()).toBe(0);
    });
  });

  describe('cursor', () => {
    it('overwrites in place after seeking back, without growing', () => {
      const w = new BinaryWriter();
      w.writeUInt32(0);
      w.writeUInt32(0xFFFFFFFF);
      w.seek(0);
      w.writeUInt32(0x11223344);
      expect(w.length).toBe(8);
      expect(w.tell()).toBe(4);
      expect(out(w)).toEqual([0x44, 0x33, 0x22, 0x11, 0xFF, 0xFF, 0xFF, 0xFF]);
    });

    it('fills a gap left by skipping past the end with zeros', () => {
      const w = new BinaryWriter();
      w.writeUInt8(1);
      w.skip(3);
      expect(w.length).toBe(1);
      w.writeUInt8(2);
      expect(out(w)).toEqual([1, 0, 0, 0, 2]);
    });

    it('throws when writing at a negative position', () => {
      const w = new BinaryWriter();
      w.seek(-1);
      expect(() => w.writeUInt8(1)).toThrow(RangeError);
    });
  });

  describe('integers', () => {
    it('writes little-endian by default', () => {
      const w = new BinaryWriter();
      w.writeUInt16(0x1234);
      w.writeUInt32(0x12345678);
      expect(out(w)).toEqual([0x34, 0x12, 0x78, 0x56, 0x34, 0x12]);
    });

    it('writes big-endian when Endians.BIG', () => {
      const w = new BinaryWriter(new Uint8Array(0), Endians.BIG);
      w.writeUInt16(0x1234);
      w.writeInt32(-2);
      w.writeUInt64(0x0102030405060708n);
      expect(out(w)).toEqual([0x12, 0x34, 0xFF, 0xFF, 0xFF, 0xFE, 1, 2, 3, 4, 5, 6, 7, 8]);
    });

    it('wraps values to their width', () => {
      const w = new BinaryWriter();
      w.writeUInt8(256 + 5);
      w.writeInt8(200);
      w.writeByte(-1);
      w.writeUInt16(0x12345);
      w.writeInt16(-1);
      w.writeUInt32(-1);
      w.writeInt32(0x1FFFFFFFF);
      expect(out(w)).toEqual([5, 200, 0xFF, 0x45, 0x23, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF]);
    });

    it('writes 0 for missing or NaN values', () => {
      const w = new BinaryWriter();
      w.writeUInt8();
      w.writeUInt16(NaN);
      w.writeUInt32(undefined as any);
      expect(out(w)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    });

    it('writes 64-bit values from numbers and bigints', () => {
      const w = new BinaryWriter();
      w.writeUInt64(1);
      w.writeUInt64(2 ** 33);
      w.writeUInt64(0xFFFFFFFFFFFFFFFFn);
      w.writeInt64(-1);
      w.writeInt64(-2n);
      w.writeUInt64(12.9);
      w.writeUInt64(Infinity);
      expect(out(w)).toEqual([
        1, 0, 0, 0, 0, 0, 0, 0,
        0, 0, 0, 0, 2, 0, 0, 0,
        0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF,
        0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF,
        0xFE, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF,
        12, 0, 0, 0, 0, 0, 0, 0,
        0, 0, 0, 0, 0, 0, 0, 0,
      ]);
    });

    it('wraps 64-bit values that do not fit', () => {
      const w = new BinaryWriter();
      w.writeUInt64(-1n);
      w.writeInt64(1n << 64n);
      const br = new BinaryReader(w.buffer);
      expect(br.readUInt64()).toBe(0xFFFFFFFFFFFFFFFFn);
      expect(br.readInt64()).toBe(0n);
    });
  });

  describe('floats', () => {
    it('writes IEEE-754 singles and doubles', () => {
      const w = new BinaryWriter();
      w.writeSingle(1);
      w.writeDouble(1);
      expect(out(w)).toEqual([0, 0, 0x80, 0x3F, 0, 0, 0, 0, 0, 0, 0xF0, 0x3F]);
    });

    it('writes big-endian floats', () => {
      const w = new BinaryWriter(new Uint8Array(0), Endians.BIG);
      w.writeSingle(1);
      expect(out(w)).toEqual([0x3F, 0x80, 0, 0]);
    });
  });

  describe('text', () => {
    it('writes Windows-1252 text without a terminator', () => {
      const w = new BinaryWriter();
      w.writeChars('KEY ');
      w.writeString('café’…');
      expect(out(w)).toEqual([0x4B, 0x45, 0x59, 0x20, 0x63, 0x61, 0x66, 0xE9, 0x92, 0x85]);
    });

    it('writes ? for characters Windows-1252 has no byte for', () => {
      const w = new BinaryWriter();
      w.writeChars('a中');
      expect(out(w)).toEqual([0x61, 0x3F]);
    });

    it('writes UTF-8 when asked', () => {
      const w = new BinaryWriter();
      w.writeChars('é', 'utf8');
      w.writeString('中', 'utf-8');
      expect(out(w)).toEqual([0xC3, 0xA9, 0xE4, 0xB8, 0xAD]);
    });

    it('writeChars accepts an array, one character per element', () => {
      const w = new BinaryWriter();
      w.writeChars(['A', 'Bc', 'é']);
      expect(out(w)).toEqual([0x41, 0x42, 0xE9]);
    });

    it('writeChar writes the first character only', () => {
      const w = new BinaryWriter();
      w.writeChar('xyz');
      w.writeChar('’');
      w.writeChar('');
      expect(out(w)).toEqual([0x78, 0x92]);
    });

    it('keeps embedded nulls', () => {
      const w = new BinaryWriter();
      w.writeChars('ab'.padEnd(4, '\0'));
      expect(out(w)).toEqual([0x61, 0x62, 0, 0]);
    });

    it('writeStringNullTerminated appends a 0 byte', () => {
      const w = new BinaryWriter();
      w.writeStringNullTerminated('hi');
      w.writeStringNullTerminated('');
      expect(out(w)).toEqual([0x68, 0x69, 0, 0]);
    });

    it('empty text writes nothing', () => {
      const w = new BinaryWriter();
      w.writeChars('');
      w.writeChars([]);
      expect(w.length).toBe(0);
    });
  });

  describe('bytes', () => {
    it('write and writeBytes copy the input', () => {
      const w = new BinaryWriter();
      const src = new Uint8Array([1, 2]);
      w.write(src);
      w.writeBytes(new Uint8Array([3]));
      src[0] = 99;
      expect(out(w)).toEqual([1, 2, 3]);
    });

    it('copies only the view, not its parent', () => {
      const w = new BinaryWriter();
      w.writeBytes(new Uint8Array([9, 1, 2, 9]).subarray(1, 3));
      expect(out(w)).toEqual([1, 2]);
    });

    it('ignores empty or missing input', () => {
      const w = new BinaryWriter();
      w.write(new Uint8Array(0));
      w.writeBytes(undefined as any);
      expect(w.length).toBe(0);
    });
  });

  it('close is a no-op', () => {
    const w = new BinaryWriter();
    w.writeUInt8(1);
    w.close();
    expect(out(w)).toEqual([1]);
  });

  it('many small writes take linear time', () => {
    const w = new BinaryWriter();
    const t0 = performance.now();
    for (let i = 0; i < 200000; i++) w.writeUInt32(i);
    const elapsed = performance.now() - t0;
    expect(w.length).toBe(800000);
    expect(new BinaryReader(w.buffer.subarray(799996)).readUInt32()).toBe(199999);
    // The old exact-size growth took ~16 s here.
    expect(elapsed).toBeLessThan(1000);
  });
});

describe('BinaryWriter -> BinaryReader round trip', () => {
  it('round-trips every type in both byte orders', () => {
    for (const endians of [Endians.LITTLE, Endians.BIG]) {
      const w = new BinaryWriter(new Uint8Array(0), endians);
      w.writeInt8(-5);
      w.writeUInt8(200);
      w.writeInt16(-300);
      w.writeUInt16(40000);
      w.writeInt32(-70000);
      w.writeUInt32(0xABCDEF01);
      w.writeInt64(-123456789012345n);
      w.writeUInt64(2n ** 63n + 5n);
      w.writeSingle(1.5);
      w.writeDouble(Math.PI);
      w.writeChars('2DA ');
      w.writeStringNullTerminated('don’t');
      w.writeBytes(new Uint8Array([1, 2, 3]));

      const br = new BinaryReader(w.buffer, endians);
      expect(br.readInt8()).toBe(-5);
      expect(br.readUInt8()).toBe(200);
      expect(br.readInt16()).toBe(-300);
      expect(br.readUInt16()).toBe(40000);
      expect(br.readInt32()).toBe(-70000);
      expect(br.readUInt32()).toBe(0xABCDEF01);
      expect(br.readInt64()).toBe(-123456789012345n);
      expect(br.readUInt64()).toBe(2n ** 63n + 5n);
      expect(br.readSingle()).toBe(1.5);
      expect(br.readDouble()).toBe(Math.PI);
      expect(br.readChars(4)).toBe('2DA ');
      expect(br.readString()).toBe('don’t');
      expect(Array.from(br.readBytes(3))).toEqual([1, 2, 3]);
      expect(br.tell()).toBe(w.length);
    }
  });

  it('round-trips all 256 byte values as text', () => {
    const all = Uint8Array.from({ length: 256 }, (_, i) => i);
    const text = new BinaryReader(all).readChars(256);
    const w = new BinaryWriter();
    w.writeChars(text);
    expect(out(w)).toEqual(Array.from(all));
  });

  it('round-trips random integers', () => {
    let seed = 12345;
    const rand = () => (seed = (seed * 1103515245 + 12345) >>> 0);
    const values = Array.from({ length: 500 }, () => rand());
    const w = new BinaryWriter();
    values.forEach((v) => { w.writeUInt32(v); w.writeInt16(v); w.writeUInt8(v); });
    const br = new BinaryReader(w.buffer);
    values.forEach((v) => {
      expect(br.readUInt32()).toBe(v);
      expect(br.readInt16()).toBe((v << 16) >> 16);
      expect(br.readUInt8()).toBe(v & 0xFF);
    });
  });
});
