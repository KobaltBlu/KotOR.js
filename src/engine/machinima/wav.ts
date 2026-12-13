/**
 * 16-bit PCM WAV files for machinima take audio.
 *
 * @file wav.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/**
 * Interleave the first `length` samples of each channel into a 16-bit PCM
 * WAV file (samples clamped to [-1, 1]). Channels shorter than `length` are
 * padded with silence.
 */
export function encodeWav(channels: Float32Array[], sampleRate: number, length: number): Uint8Array {
  const count = Math.max(1, channels.length);
  const frames = Math.max(0, Math.floor(length));
  const dataBytes = frames * count * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, count, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * count * 2, true);
  view.setUint16(32, count * 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, dataBytes, true);
  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < count; c++) {
      const sample = channels[c]?.[i] ?? 0;
      const clamped = sample > 1 ? 1 : sample < -1 ? -1 : (sample || 0);
      view.setInt16(offset, clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff), true);
      offset += 2;
    }
  }
  return bytes;
}
