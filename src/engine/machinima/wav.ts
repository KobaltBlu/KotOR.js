/**
 * WAV files for machinima take audio.
 *
 * @file wav.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/**
 * `float32` keeps the mix exactly as rendered, peaks above full scale
 * included, so a loud fight can be turned down in the edit without the
 * clipping 16-bit would bake in. `pcm16` clamps to [-1, 1].
 */
export type WavFormat = 'pcm16' | 'float32';

/**
 * Interleave the first `length` samples of each channel into a WAV file.
 * Channels shorter than `length` are padded with silence.
 */
export function encodeWav(channels: Float32Array[], sampleRate: number, length: number, format: WavFormat = 'pcm16'): Uint8Array {
  const float = format === 'float32';
  const count = Math.max(1, channels.length);
  const frames = Math.max(0, Math.floor(length));
  const sampleBytes = float ? 4 : 2;
  const dataBytes = frames * count * sampleBytes;
  // IEEE float needs the extended fmt chunk (cbSize 0) and a fact chunk.
  const fmtBytes = float ? 18 : 16;
  const factBytes = float ? 12 : 0;
  const dataOffset = 12 + 8 + fmtBytes + factBytes + 8;
  const bytes = new Uint8Array(dataOffset + dataBytes);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  ascii(0, 'RIFF');
  view.setUint32(4, dataOffset - 8 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, fmtBytes, true);
  view.setUint16(20, float ? 3 : 1, true); // IEEE float / PCM
  view.setUint16(22, count, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * count * sampleBytes, true);
  view.setUint16(32, count * sampleBytes, true);
  view.setUint16(34, sampleBytes * 8, true);
  let offset = 20 + fmtBytes;
  if (float) {
    view.setUint16(36, 0, true); // cbSize
    ascii(offset, 'fact');
    view.setUint32(offset + 4, 4, true);
    view.setUint32(offset + 8, frames, true);
    offset += 12;
  }
  ascii(offset, 'data');
  view.setUint32(offset + 4, dataBytes, true);
  offset = dataOffset;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < count; c++) {
      const sample = channels[c]?.[i] || 0;
      if (float) {
        view.setFloat32(offset, sample, true);
      } else {
        const clamped = sample > 1 ? 1 : sample < -1 ? -1 : sample;
        view.setInt16(offset, clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff), true);
      }
      offset += sampleBytes;
    }
  }
  return bytes;
}
