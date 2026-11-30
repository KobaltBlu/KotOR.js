/**
 * @jest-environment node
 *
 * TSL's Telos force field (tel_force_wall_2) is a compressed cycle TPC whose
 * header says 512x512 with one mip, while its pixel payload is four 256x256
 * frames, each with a full mip chain (the header's data size). The TXI follows
 * that payload. Looking for it after a single 512x512 mip read pixels instead,
 * so the texture lost its cycle and drew four frames as one image.
 */
import { describe, expect, test } from '@jest/globals';
import { TPCObject } from '@core/resource/TPCObject';
import { TXIPROCEDURETYPE } from '@core/enums/graphics/txi/TXIPROCEDURETYPE';

const HEADER = 128;
const ENCODING_RGBA = 4; // DXT5

function dxt5ChainBytes(size: number): number {
  let total = 0;
  for (let w = size; ; w >>= 1) {
    total += Math.max(1, (w + 3) >> 2) ** 2 * 16;
    if (w <= 1) break;
  }
  return total;
}

function cycleTpc(txi: string, pixelByte: number): Uint8Array {
  const dataSize = 4 * dxt5ChainBytes(256);
  const text = new TextEncoder().encode(txi);
  const file = new Uint8Array(HEADER + dataSize + text.length);
  const view = new DataView(file.buffer);
  view.setUint32(0, dataSize, true);
  view.setFloat32(4, 0.5, true);
  view.setUint16(8, 512, true);
  view.setUint16(10, 512, true);
  file[12] = ENCODING_RGBA;
  file[13] = 1;
  // Printable pixel bytes where a one-mip 512x512 payload would end.
  file.fill(pixelByte, HEADER, HEADER + dataSize);
  file.set(text, HEADER + dataSize);
  return file;
}

const TXI_TEXT = 'xbox_downsample 256\r\nblending additive\r\nproceduretype cycle\r\nnumx 2\r\nnumy 2\r\nfps 16\r\n\r\ndecal 1\r\n\r\nclamp 0';

describe('compressed cycle TPC TXI offset', () => {
  test('finds the TXI after the full payload the header data size gives', () => {
    const tpc = new TPCObject({ file: cycleTpc(TXI_TEXT, 0x6b), filename: 'tel_force_wall_2' } as any);
    expect(tpc.getTxiOffset()).toBe(HEADER + 4 * dxt5ChainBytes(256));
    expect(tpc.txi.procedureType).toBe(TXIPROCEDURETYPE.CYCLE);
    expect(tpc.txi.numx).toBe(2);
    expect(tpc.txi.numy).toBe(2);
    expect(tpc.txi.fps).toBe(16);
  });

  test('splits it into four 256x256 frames', () => {
    const tpc = new TPCObject({ file: cycleTpc(TXI_TEXT, 0x6b), filename: 'tel_force_wall_2' } as any);
    const dds = tpc.getDDS(true);
    expect(dds.frameCount).toBe(4);
    expect(dds.width).toBe(256);
    expect(dds.height).toBe(256);
  });
});
