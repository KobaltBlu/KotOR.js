import { AudioEngine } from "@engine/audio/AudioEngine";
import { encodeWav } from "@engine/machinima/wav";

/**
 * Renders the game's sound in step with a frame-by-frame take.
 *
 * At "go" the audio engine moves all its sound onto an OfflineAudioContext.
 * After each video frame the context renders exactly the next 1/fps of audio
 * and then suspends, so sound advances with game time, however slowly the
 * frames are drawn. Sounds the game starts during a tick begin at that
 * tick's time, on the matching video frame (up to one 128-sample render
 * block, 2.7 ms at 48 kHz, late). When the take ends the sound moves back to the live context and the
 * rendered audio comes out as a 32-bit float WAV that starts on the take's
 * first frame, so peaks above full scale survive for the edit to turn down.
 *
 * @file MachinimaAudioCapture.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface MachinimaTakeAudio {
  blob: Blob;
  url: string;
  sampleRate: number;
  seconds: number;
}

/** Web Audio renders in blocks of this many samples; suspends land on block boundaries. */
const RENDER_QUANTUM = 128;

/** The render block boundary a suspend at this time lands on (Chrome rounds up to the next one). */
export function suspendBlock(seconds: number, sampleRate: number): number {
  return Math.ceil((seconds * sampleRate) / RENDER_QUANTUM - 1e-9);
}

export class MachinimaAudioCapture {
  private ctx: OfflineAudioContext | null = null;
  private rendering: Promise<AudioBuffer> | null = null;
  private engine: AudioEngine | null = null;
  private fps = 60;
  private block = -1;
  private pending = false;
  private exhausted = false;

  /** True while the engine's sound goes to the capture context. */
  get active(): boolean {
    return !!this.engine;
  }

  /** True while audio for the last frame is still rendering (the game should wait). */
  get busy(): boolean {
    return this.pending;
  }

  static canCapture(): boolean {
    return typeof OfflineAudioContext !== 'undefined';
  }

  /** Make the capture context (room for `seconds` of audio) before the countdown. */
  async prepare(seconds: number, sampleRate = 48000): Promise<void> {
    this.discard();
    this.ctx = await AudioEngine.prepareCapture(seconds, sampleRate);
  }

  /** At "go": send the game's sound to the capture context. Time 0 is now. */
  start(fps: number): boolean {
    const ctx = this.ctx;
    if (!ctx || this.engine) return false;
    const engine = AudioEngine.GetAudioEngine();
    if (engine.capturing) return false;
    this.fps = fps;
    this.block = 0;
    this.pending = false;
    this.exhausted = false;
    engine.beginCapture(ctx);
    this.engine = engine;
    return true;
  }

  /** After video frame `frame` (0-based) is drawn: render audio up to the next frame's time. */
  advance(frame: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.engine || this.exhausted) return;
    const time = (frame + 1) / this.fps;
    const block = suspendBlock(time, ctx.sampleRate);
    if (block <= this.block) return;
    if (block * RENDER_QUANTUM >= ctx.length) {
      this.exhausted = true;
      console.warn('Machinima: the take ran past its audio; the rest of the take is silent');
      return;
    }
    this.block = block;
    this.pending = true;
    ctx.suspend(time).then(() => { this.pending = false; }, (error) => {
      this.pending = false;
      this.exhausted = true;
      console.warn('Machinima: audio stopped rendering', error);
    });
    if (!this.rendering) {
      this.rendering = ctx.startRendering();
      this.rendering.catch((error) => console.warn('Machinima: audio render failed', error));
    } else {
      ctx.resume().catch((error) => console.warn('Machinima: audio render could not resume', error));
    }
  }

  /**
   * Give the sound back to the live context now, then finish rendering and
   * return the first `frames` frames' worth of audio as a WAV (null when
   * nothing was captured).
   */
  async stop(frames: number): Promise<MachinimaTakeAudio | null> {
    const ctx = this.ctx;
    const engine = this.engine;
    this.engine = null;
    if (engine) engine.endCapture();
    if (!ctx || !this.rendering) { this.discard(); return null; }
    try {
      await waitUntil(() => !this.pending);
      const rendering = this.rendering;
      // Nothing is connected now, so the rest renders as silence.
      ctx.resume().catch(() => { /* already running or finished */ });
      const buffer = await rendering;
      const length = Math.min(buffer.length, Math.round((frames / this.fps) * buffer.sampleRate));
      const channels: Float32Array[] = [];
      for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
      const blob = new Blob([encodeWav(channels, buffer.sampleRate, length, 'float32') as BlobPart], { type: 'audio/wav' });
      return { blob, url: URL.createObjectURL(blob), sampleRate: buffer.sampleRate, seconds: length / buffer.sampleRate };
    } finally {
      this.discard();
    }
  }

  /** Drop the capture context (if a take ends before "go"). */
  discard(): void {
    if (this.engine) { this.engine.endCapture(); this.engine = null; }
    this.ctx = null;
    this.rendering = null;
    this.pending = false;
    this.block = -1;
  }
}

function waitUntil(done: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    const check = () => (done() ? resolve() : setTimeout(check, 4));
    check();
  });
}
