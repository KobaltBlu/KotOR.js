import { describe, expect, it } from '@jest/globals';
import { ByteReader } from '@engine/multiplayer/wire/ByteReader';
import { ByteWriter } from '@engine/multiplayer/wire/ByteWriter';
import { MAX_MESSAGE_BYTES, openEnvelope, sealEnvelope } from '@engine/multiplayer/wire/envelope';
import { ProtocolError } from '@engine/multiplayer/wire/ProtocolError';

describe('message envelope', () => {
  it('has a fixed byte layout', () => {
    const sealed = sealEnvelope(7, 0x01020304, new Uint8Array([0xaa, 0xbb]));
    expect([...sealed]).toEqual([
      0x4b, 0x4a, 17, 7, 0x04, 0x03, 0x02, 0x01, 2, 0, 0, 0, 0xaa, 0xbb,
    ]);
    expect(openEnvelope(sealed)).toEqual({ kind: 7, sequence: 0x01020304, body: new Uint8Array([0xaa, 0xbb]) });
  });

  it('rejects other data, other versions, truncation and trailing bytes', () => {
    const good = sealEnvelope(1, 1, new Uint8Array([1, 2, 3]));
    const wrongMagic = good.slice(); wrongMagic[0] = 0;
    const wrongVersion = good.slice(); wrongVersion[2] = 99;
    const trailing = new Uint8Array([...good, 0]);
    for(const bad of [wrongMagic, wrongVersion, trailing, good.slice(0, -1), new Uint8Array(0)]){
      expect(() => openEnvelope(bad)).toThrow(ProtocolError);
    }
  });

  it('refuses messages over the size limit in both directions', () => {
    expect(() => sealEnvelope(1, 1, new Uint8Array(MAX_MESSAGE_BYTES))).toThrow(ProtocolError);
    expect(() => openEnvelope(new Uint8Array(MAX_MESSAGE_BYTES + 1))).toThrow(ProtocolError);
  });
});

describe('byte reader and writer', () => {
  it('returns what was written, growing past the first buffer', () => {
    const bytes = new ByteWriter(2).u8(255).u16(65535).u32(0x7fffffff).i32(-5).f32(1.5).bool(true).string('Dantooïne').finish();
    const reader = new ByteReader(bytes);
    expect([reader.u8(), reader.u16(), reader.u32(), reader.i32(), reader.f32(), reader.bool(), reader.string()])
      .toEqual([255, 65535, 0x7fffffff, -5, 1.5, true, 'Dantooïne']);
    expect(reader.remaining).toBe(0);
  });

  it('skips the unread rest of a block', () => {
    const bytes = new ByteWriter().block((w) => w.u8(1).string('added in a later version')).u8(9).finish();
    const reader = new ByteReader(bytes);
    expect(reader.block().u8()).toBe(1);
    expect(reader.u8()).toBe(9);
  });

  it('keeps a block from reading past its own end', () => {
    const block = new ByteReader(new ByteWriter().block((w) => w.u8(1)).u32(5).finish()).block();
    block.u8();
    expect(() => block.u8()).toThrow(ProtocolError);
  });

  it('refuses numbers that are not finite, long text and broken text', () => {
    expect(() => new ByteReader(new ByteWriter().f32(NaN).finish()).f32()).toThrow(ProtocolError);
    expect(() => new ByteReader(new ByteWriter().f32(Infinity).finish()).f32()).toThrow(ProtocolError);
    expect(() => new ByteReader(new ByteWriter().string('abcdef').finish()).string(5)).toThrow(ProtocolError);
    expect(() => new ByteReader(new Uint8Array([1, 0, 0, 0, 0xff])).string()).toThrow(ProtocolError);
  });
});
