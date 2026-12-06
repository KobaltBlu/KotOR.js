/**
 * Frame-by-frame takes: the IVF container and the bitrate.
 */
import { describe, expect, it } from '@jest/globals';
import { frameBitrate, ivfFrameHeader, ivfHeader } from '@engine/machinima/MachinimaFrameRecorder';

describe('MachinimaFrameRecorder IVF output', () => {
  it('writes the 32-byte IVF header with size, frame rate and frame count', () => {
    const bytes = ivfHeader('VP90', 3840, 2160, 60, 511);
    const view = new DataView(bytes.buffer);
    expect(bytes.length).toBe(32);
    expect(String.fromCharCode(...bytes.subarray(0, 4))).toBe('DKIF');
    expect(view.getUint16(4, true)).toBe(0);
    expect(view.getUint16(6, true)).toBe(32);
    expect(String.fromCharCode(...bytes.subarray(8, 12))).toBe('VP90');
    expect(view.getUint16(12, true)).toBe(3840);
    expect(view.getUint16(14, true)).toBe(2160);
    // Time base 1/60: frame indexes count in frames.
    expect(view.getUint32(16, true)).toBe(60);
    expect(view.getUint32(20, true)).toBe(1);
    expect(view.getUint32(24, true)).toBe(511);
  });

  it('writes each frame header as its size and a 64-bit frame index', () => {
    const view = new DataView(ivfFrameHeader(123456, 2 ** 32 + 7).buffer);
    expect(view.getUint32(0, true)).toBe(123456);
    expect(view.getUint32(4, true)).toBe(7);
    expect(view.getUint32(8, true)).toBe(1);
  });

  it('scales the bitrate with the frame size, within 10-150 Mbit/s', () => {
    expect(frameBitrate(3840, 2160, 60)).toBe(Math.round(3840 * 2160 * 60 * 0.2));
    expect(frameBitrate(320, 180, 30)).toBe(10e6);
    expect(frameBitrate(7680, 4320, 60)).toBe(150e6);
  });
});
