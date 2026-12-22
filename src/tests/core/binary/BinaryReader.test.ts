/**
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { Endians } from '@core/enums/resource/Endians';
import { BinaryReader } from '@core/binary/BinaryReader';
import { BinaryWriter } from '@core/binary/BinaryWriter';

const bytes = (...b: number[]) => new Uint8Array(b);

describe('BinaryReader', () => {
  describe('cursor', () => {
    it('starts at 0 and reports length', () => {
      const br = new BinaryReader(bytes(1, 2, 3));
      expect(br.tell()).toBe(0);
      expect(br.position).toBe(0);
      expect(br.length()).toBe(3);
    });

    it('seek and skip reposition the cursor', () => {
      const br = new BinaryReader(bytes(1, 2, 3, 4, 5));
      br.skip(2);
      expect(br.readUInt8()).toBe(3);
      br.seek(0);
      expect(br.readUInt8()).toBe(1);
      br.skip(-1);
      expect(br.readUInt8()).toBe(1);
      br.position = 4;
      expect(br.readUInt8()).toBe(5);
    });
  });

  describe('integers', () => {
    it('reads signed and unsigned 8-bit values', () => {
      const br = new BinaryReader(bytes(0x7F, 0x80, 0xFF, 0x00));
      expect(br.readInt8()).toBe(127);
      expect(br.readInt8()).toBe(-128);
      br.seek(1);
      expect(br.readUInt8()).toBe(0x80);
      expect(br.readByte()).toBe(0xFF);
      br.seek(2);
      expect(br.readSByte()).toBe(-1);
      expect(br.tell()).toBe(3);
    });

    it('reads little-endian 16/32-bit values and advances', () => {
      const br = new BinaryReader(bytes(0x78, 0x56, 0x34, 0x12, 0xFF, 0xFE, 0xFF, 0xFF, 0xFF, 0xFF), Endians.LITTLE);
      expect(br.readUInt32()).toBe(0x12345678);
      expect(br.tell()).toBe(4);
      expect(br.readInt16()).toBe(-257);
      expect(br.tell()).toBe(6);
      expect(br.readInt32()).toBe(-1);
      br.seek(4);
      expect(br.readUInt16()).toBe(0xFEFF);
      br.seek(6);
      expect(br.readUInt32()).toBe(0xFFFFFFFF);
    });

    it('reads big-endian values', () => {
      const br = new BinaryReader(bytes(0x12, 0x34, 0x56, 0x78), Endians.BIG);
      expect(br.readUInt32()).toBe(0x12345678);
      br.seek(0);
      expect(br.readUInt16()).toBe(0x1234);
      expect(br.readInt16()).toBe(0x5678);
    });

    it('switches byte order with setEndian', () => {
      const br = new BinaryReader(bytes(0x12, 0x34));
      br.setEndian(Endians.BIG);
      expect(br.isLE).toBe(false);
      expect(br.readUInt16()).toBe(0x1234);
      br.setEndian(Endians.LITTLE);
      br.seek(0);
      expect(br.readUInt16()).toBe(0x3412);
    });

    it('reads 64-bit values as bigint', () => {
      const br = new BinaryReader(bytes(1, 0, 0, 0, 2, 0, 0, 0, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF));
      expect(br.readUInt64()).toBe(0x0000000200000001n);
      expect(br.readInt64()).toBe(-1n);
      br.seek(8);
      expect(br.readUInt64()).toBe(0xFFFFFFFFFFFFFFFFn);
    });
  });

  describe('floats', () => {
    it('reads singles and doubles in both byte orders', () => {
      const le = new Uint8Array(12);
      new DataView(le.buffer).setFloat32(0, 1.5, true);
      new DataView(le.buffer).setFloat64(4, Math.PI, true);
      const br = new BinaryReader(le);
      expect(br.readSingle()).toBe(1.5);
      expect(br.readDouble()).toBe(Math.PI);

      const be = new Uint8Array(4);
      new DataView(be.buffer).setFloat32(0, -2.25, false);
      expect(new BinaryReader(be, Endians.BIG).readSingle()).toBe(-2.25);
    });

    it('preserves NaN and infinities', () => {
      const buf = new Uint8Array(12);
      const dv = new DataView(buf.buffer);
      dv.setFloat32(0, NaN, true);
      dv.setFloat32(4, Infinity, true);
      dv.setFloat32(8, -Infinity, true);
      const br = new BinaryReader(buf);
      expect(br.readSingle()).toBeNaN();
      expect(br.readSingle()).toBe(Infinity);
      expect(br.readSingle()).toBe(-Infinity);
    });
  });

  describe('views into a larger buffer', () => {
    const backing = bytes(0xAA, 0xBB, 0x01, 0x00, 0x00, 0x00, 0xCC, 0xDD);
    const view = backing.subarray(2, 6);

    it('reads from the view start, not the parent buffer start', () => {
      const br = new BinaryReader(view);
      expect(br.length()).toBe(4);
      expect(br.readUInt32()).toBe(1);
    });

    it('reads every type relative to the view', () => {
      const parent = new Uint8Array(32);
      const w = new BinaryWriter();
      w.writeInt16(-2); w.writeSingle(3.5); w.writeDouble(-0.125); w.writeUInt64(7n);
      parent.set(w.buffer, 5);
      const br = new BinaryReader(parent.subarray(5, 5 + w.length));
      expect(br.readInt16()).toBe(-2);
      expect(br.readSingle()).toBe(3.5);
      expect(br.readDouble()).toBe(-0.125);
      expect(br.readUInt64()).toBe(7n);
    });

    it('does not read past the end of the view into the parent', () => {
      const br = new BinaryReader(backing.subarray(0, 3));
      expect(br.readUInt32()).toBe(0);
      br.seek(2);
      expect(br.readUInt16()).toBe(0);
    });

    it('reuse respects the new view', () => {
      const br = new BinaryReader(bytes(9));
      br.readUInt8();
      br.reuse(view);
      expect(br.tell()).toBe(0);
      expect(br.readUInt32()).toBe(1);
    });
  });

  describe('out-of-range reads', () => {
    it('return 0 for numbers that do not fully fit, and advance by their width', () => {
      const br = new BinaryReader(bytes(1, 2, 3));
      expect(br.readUInt32()).toBe(0);
      expect(br.tell()).toBe(4);
      br.seek(2);
      expect(br.readInt16()).toBe(0);
      expect(br.tell()).toBe(4);
      br.seek(3);
      expect(br.readUInt8()).toBe(0);
      expect(br.readInt8()).toBe(0);
      expect(br.readSingle()).toBe(0);
      expect(br.readDouble()).toBe(0);
      expect(br.readUInt64()).toBe(0n);
      expect(br.readInt64()).toBe(0n);
      expect(br.tell()).toBe(3 + 1 + 1 + 4 + 8 + 8 + 8);
    });

    it('never throws on an empty buffer', () => {
      const br = new BinaryReader(new Uint8Array(0));
      expect(br.readUInt8()).toBe(0);
      expect(br.readUInt16()).toBe(0);
      expect(br.readUInt32()).toBe(0);
      expect(br.readChar()).toBe('\0');
      expect(br.readChars(4)).toBe('');
      expect(br.readString()).toBe('');
      expect(br.readBytes(4).length).toBe(0);
    });

    it('return 0 at negative positions', () => {
      const br = new BinaryReader(bytes(1, 2, 3, 4));
      br.seek(-2);
      expect(br.readUInt32()).toBe(0);
      expect(br.tell()).toBe(2);
    });
  });

  describe('characters and strings', () => {
    it('readChar reads one Windows-1252 character', () => {
      const br = new BinaryReader(bytes(0x41, 0xE9, 0x92, 0x80));
      expect(br.readChar()).toBe('A');
      expect(br.readChar()).toBe('é');
      expect(br.readChar()).toBe('’');
      expect(br.readChar()).toBe('€');
      expect(br.readChar()).toBe('\0');
      expect(br.tell()).toBe(5);
    });

    it('readChars reads fixed-length Windows-1252 text', () => {
      const br = new BinaryReader(bytes(0x4B, 0x45, 0x59, 0x20, 0x63, 0x61, 0x66, 0xE9, 0x92));
      expect(br.readChars(4)).toBe('KEY ');
      expect(br.readChars(5)).toBe('café’');
    });

    it('readChars keeps embedded nulls', () => {
      expect(new BinaryReader(bytes(0x61, 0, 0, 0)).readChars(4)).toBe('a\0\0\0');
    });

    it('readChars returns only the bytes that exist but advances by num', () => {
      const br = new BinaryReader(bytes(0x41, 0x42));
      expect(br.readChars(4)).toBe('AB');
      expect(br.tell()).toBe(4);
      expect(br.readChars(2)).toBe('');
      expect(br.tell()).toBe(6);
    });

    it('readChars decodes UTF-8 when asked', () => {
      expect(new BinaryReader(bytes(0xC3, 0xA9, 0x21)).readChars(3, 'utf8')).toBe('é!');
      expect(new BinaryReader(bytes(0xC3, 0xA9)).readChars(2, 'utf-8')).toBe('é');
      expect(new BinaryReader(bytes(0xC3, 0xA9)).readChars(2)).toBe('Ã©');
    });

    it('readChars of 0 or a negative count reads nothing', () => {
      const br = new BinaryReader(bytes(0x41));
      expect(br.readChars(0)).toBe('');
      expect(br.readChars(-3)).toBe('');
      expect(br.tell()).toBe(0);
    });

    it('readString reads to the terminator and steps past it', () => {
      const br = new BinaryReader(bytes(0x68, 0x69, 0, 0x6F, 0x6B, 0));
      expect(br.readString()).toBe('hi');
      expect(br.tell()).toBe(3);
      expect(br.readString()).toBe('ok');
      expect(br.tell()).toBe(6);
    });

    it('readString keeps bytes of 0x80 and above', () => {
      expect(new BinaryReader(bytes(0x63, 0x61, 0x66, 0xE9, 0x21, 0)).readString()).toBe('café!');
      expect(new BinaryReader(bytes(0x92, 0x85, 0)).readString()).toBe('’…');
    });

    it('readString without a terminator reads to the end', () => {
      const br = new BinaryReader(bytes(0x61, 0x62));
      expect(br.readString()).toBe('ab');
      expect(br.tell()).toBe(2);
      expect(br.readString()).toBe('');
    });

    it('readString of an immediate terminator is empty', () => {
      const br = new BinaryReader(bytes(0, 0x61));
      expect(br.readString()).toBe('');
      expect(br.tell()).toBe(1);
    });
  });

  describe('bytes', () => {
    it('readBytes returns a copy and advances', () => {
      const src = bytes(1, 2, 3, 4);
      const br = new BinaryReader(src);
      const out = br.readBytes(2);
      expect(Array.from(out)).toEqual([1, 2]);
      expect(br.tell()).toBe(2);
      out[0] = 99;
      expect(src[0]).toBe(1);
      expect(out.byteOffset).toBe(0);
    });

    it('readBytes returns only the bytes that exist but advances by num', () => {
      const br = new BinaryReader(bytes(1, 2, 3));
      br.seek(2);
      expect(Array.from(br.readBytes(4))).toEqual([3]);
      expect(br.tell()).toBe(6);
      expect(br.readBytes(2).length).toBe(0);
      expect(br.tell()).toBe(8);
    });

    it('readBytes from a view copies the right bytes', () => {
      const br = new BinaryReader(bytes(9, 9, 1, 2, 3).subarray(2));
      expect(Array.from(br.readBytes(3))).toEqual([1, 2, 3]);
    });
  });

  describe('slice', () => {
    it('returns a new reader over a copy of the range', () => {
      const src = bytes(1, 2, 3, 4, 5);
      const br = new BinaryReader(src, Endians.BIG);
      const s = br.slice(1, 3);
      expect(s.length()).toBe(2);
      expect(s.endians).toBe(Endians.BIG);
      expect(s.readUInt16()).toBe(0x0203);
      src[1] = 0;
      expect(s.buffer[0]).toBe(2);
    });

    it('defaults end to the end of the buffer', () => {
      expect(new BinaryReader(bytes(1, 2, 3)).slice(1).length()).toBe(2);
      expect(new BinaryReader(bytes(1, 2, 3)).slice().length()).toBe(3);
    });

    it('treats an explicit end of 0 as an empty range', () => {
      expect(new BinaryReader(bytes(1, 2, 3)).slice(1, 0).length()).toBe(0);
    });

    it('slices relative to a view', () => {
      const s = new BinaryReader(bytes(9, 9, 1, 2, 3).subarray(2)).slice(1);
      expect(Array.from(s.buffer)).toEqual([2, 3]);
    });
  });

  it('dispose empties the reader', () => {
    const br = new BinaryReader(bytes(1, 2));
    br.readUInt8();
    br.dispose();
    expect(br.length()).toBe(0);
    expect(br.tell()).toBe(0);
    expect(br.readUInt8()).toBe(0);
  });
});
