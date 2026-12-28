/**
 * @jest-environment node
 *
 * A TPC's text follows its pictures. Both games count a side that halves to
 * nothing as no picture data, so on narrow textures they start reading inside
 * the last pictures and the first setting is lost with them. On square ones
 * (fx_static, whose last picture ends in "1((") the text is read whole.
 */
import { describe, expect, test } from '@jest/globals';
import * as fs from 'fs';
import { TXI } from '@core/resource/TXI';
import { TXIBlending } from '@core/enums/graphics/txi/TXIBlending';
import { ENCODING } from '@core/enums/graphics/tpc/Encoding';
import { TPCObject } from '@core/resource/TPCObject';

/** A TPC with every picture down to 1x1, all bytes `fill`, then `text`. */
function tpc(width: number, height: number, encoding: ENCODING, compressed: boolean, text: string, fill = 0x28): TPCObject {
  const mips = TPCObject.generateMipMapCountForDimensions(width, height);
  const pixels = TPCObject.mipChainByteLength(width, height, mips, compressed, encoding);
  const file = new Uint8Array(128 + pixels + text.length).fill(fill, 128);
  const view = new DataView(file.buffer);
  if (compressed) view.setUint32(0, TPCObject.getCompressedMipByteLength(width, height, encoding), true);
  view.setFloat32(4, 1, true);
  view.setUint16(8, width, true);
  view.setUint16(10, height, true);
  file[12] = encoding;
  file[13] = mips;
  file.set(new TextEncoder().encode(text), 128 + pixels);
  return new TPCObject({ file, filename: 'test' } as any);
}

describe('settings text after the pictures of a TPC', () => {
  test('a square texture keeps its first setting, whatever its last picture holds', () => {
    const { txi } = tpc(64, 64, ENCODING.RGB, false, 'blending additive\r\ndecal 1\r\ncompresstexture 0\r\n');
    expect(txi.blending).toBe(TXIBlending.ADDITIVE);
    expect(txi.decal).toBe(1);
  });

  test.each([0x28, 0xff, 0x00])('a narrow compressed texture loses its first setting and keeps the rest (picture byte %d)', (fill) => {
    const { txi } = tpc(128, 512, ENCODING.RGBA, true, 'blending additive\r\ndownsamplemax 0\r\ndecal 1\r\n', fill);
    expect(txi.blending).toBe(TXIBlending.NONE);
    expect(txi.decal).toBe(1);
  });

  test('a narrow texture with a single setting has none left', () => {
    expect(tpc(64, 128, ENCODING.RGBA, true, 'envmaptexture CM_Baremetal\r\n').txi.envMapTexture).toBeNull();
    expect(tpc(64, 128, ENCODING.RGB, true, 'envmaptexture CM_Baremetal\r\n').txi.envMapTexture).toBeNull();
  });

  test('an uncompressed narrow texture loses its first setting too', () => {
    const { txi } = tpc(512, 64, ENCODING.RGB, false, 'compresstexture 0\r\nblending punchthrough\r\n');
    expect(txi.isCompressed).toBe(true);
    expect(txi.blending).toBe(TXIBlending.PUNCHTHROUGH);
  });

  test('a setting must be the first word of its line', () => {
    expect(new TXI('1((blending additive\r\ndecal 1').blending).toBe(TXIBlending.NONE);
  });

  test('narrow textures saved here keep every setting', () => {
    for (const compressed of [true, false]) {
      const file = TPCObject.toExportBuffer({ width: 16, height: 64, rgba: new Uint8Array(16 * 64 * 4), encoding: ENCODING.RGBA, compressed, txi: 'blending additive\ndecal 1' } as any);
      const { txi } = new TPCObject({ file, filename: 'saved' } as any);
      expect(txi.blending).toBe(TXIBlending.ADDITIVE);
      expect(txi.decal).toBe(1);
    }
  });

  test('fx_static.tpc TXI resolves to additive + decal', () => {
    const path = 'exports/k1/texture/fx_static.tpc';
    if (!fs.existsSync(path)) {
      return; // optional asset
    }
    const buf = new Uint8Array(fs.readFileSync(path));
    const tpc = new TPCObject({ file: buf, filename: 'fx_static' } as any);
    expect(tpc.txi.blending).toBe(TXIBlending.ADDITIVE);
    expect(tpc.txi.decal).toBe(1);
  });

  test('force-cage PLC_FrcDist TXI resolves to additive', () => {
    for (const name of ['plc_frcdist01', 'plc_frcdist02']) {
      const path = `exports/k1/texture/${name}.tpc`;
      if (!fs.existsSync(path)) {
        continue;
      }
      const buf = new Uint8Array(fs.readFileSync(path));
      const tpc = new TPCObject({ file: buf, filename: name } as any);
      expect(tpc.txi.blending).toBe(TXIBlending.ADDITIVE);
    }
  });
});
