/**
 * The ffmpeg command a take's copy button puts on the clipboard.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { takeFfmpegCommand } from '@engine/machinima/MachinimaRecorder';

const audio = { blob: new Blob(), url: '', sampleRate: 48000, seconds: 3 };

describe('take ffmpeg command', () => {
  it('joins a frame-by-frame take and its sound into one WebM, copying the video', () => {
    expect(takeFfmpegCommand({ name: 'bridge-1000', mimeType: 'video/x-ivf', audio })).toBe(
      'ffmpeg -i "bridge-1000.ivf" -i "bridge-1000.wav" -map 0:v -map 1:a -c:v copy -c:a libopus -b:a 192k "bridge-1000.webm"',
    );
  });

  it('just rewraps a silent frame-by-frame take', () => {
    expect(takeFfmpegCommand({ name: 'bridge-1000', mimeType: 'video/x-ivf' })).toBe(
      'ffmpeg -i "bridge-1000.ivf" -c:v copy "bridge-1000.webm"',
    );
  });

  it('has nothing to do for a real-time take, which is one WebM already', () => {
    expect(takeFfmpegCommand({ name: 'bridge-1000', mimeType: 'video/webm;codecs=vp9,opus', audio })).toBeNull();
  });
});
