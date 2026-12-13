import { GpuAreaView } from "@engine/render/gpu/GpuAreaView";
import { GameLoop } from "@engine/runtime/GameLoop";
import { GameStateEvents } from "@engine/runtime/GameStateEvents";
import type { MachinimaTake } from "@engine/machinima/MachinimaRecorder";
import { MachinimaAudioCapture } from "@engine/machinima/MachinimaAudioCapture";
import { VideoManager } from "@engine/managers/VideoManager";

/**
 * Records a take frame by frame. While it runs, the game steps exactly 1/fps
 * per tick and draws every tick; each drawn frame is encoded to VP9 with
 * WebCodecs and given its exact timestamp. A frame that takes longer than
 * 1/fps to draw just makes the take run slower than real time, so the video
 * plays smoothly at any resolution.
 *
 * The game's sound is rendered in step with the frames (MachinimaAudioCapture)
 * and comes with the take as a WAV that starts on its first frame.
 *
 * The video file is IVF (the plain VP8/VP9 frame container), which ffmpeg and
 * VLC read directly.
 *
 * @file MachinimaFrameRecorder.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** VP9 profile 0 at the lowest level that fits, then any VP9, then VP8. */
const CODECS = ['vp09.00.51.08', 'vp09.00.61.08', 'vp09.00.41.08', 'vp8'];

/** Frames the encoder may hold before the game waits for it. */
const MAX_QUEUE = 3;

/** Bits per second for frame-by-frame takes: about 0.2 bits a pixel a frame, 10-150 Mbit/s. */
export function frameBitrate(width: number, height: number, fps: number): number {
  return Math.round(Math.min(150e6, Math.max(10e6, width * height * fps * 0.2)));
}

/** A 32-byte IVF file header. */
export function ivfHeader(fourcc: string, width: number, height: number, fps: number, frames: number): Uint8Array {
  const bytes = new Uint8Array(32);
  const view = new DataView(bytes.buffer);
  bytes.set([0x44, 0x4b, 0x49, 0x46]); // DKIF
  view.setUint16(4, 0, true);
  view.setUint16(6, 32, true);
  for (let i = 0; i < 4; i++) bytes[8 + i] = fourcc.charCodeAt(i);
  view.setUint16(12, width, true);
  view.setUint16(14, height, true);
  view.setUint32(16, fps, true);
  view.setUint32(20, 1, true);
  view.setUint32(24, frames, true);
  return bytes;
}

/** A 12-byte IVF frame header: the frame's size, then its index in 1/fps units. */
export function ivfFrameHeader(size: number, index: number): Uint8Array {
  const bytes = new Uint8Array(12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, size, true);
  view.setUint32(4, index >>> 0, true);
  view.setUint32(8, Math.floor(index / 0x100000000), true);
  return bytes;
}

let nextTakeId = 1_000;

export class MachinimaFrameRecorder {
  private encoder: VideoEncoder | null = null;
  private parts: Uint8Array[] = [];
  private frames = 0;
  private fps = 60;
  private size: [number, number] = [0, 0];
  private fourcc = 'VP90';
  private startedAt = 0;
  private error: unknown = null;
  private readonly audio = new MachinimaAudioCapture();
  private audioPrepared = false;

  get recording(): boolean {
    return !!this.encoder;
  }

  /** Frames encoded so far in this take. */
  get frameCount(): number {
    return this.frames;
  }

  static canRecord(): boolean {
    return typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
  }

  /** Pick the first codec the browser can encode at this size. */
  private static async pickConfig(width: number, height: number, fps: number): Promise<VideoEncoderConfig> {
    for (const codec of CODECS) {
      const config: VideoEncoderConfig = {
        codec, width, height, framerate: fps,
        bitrate: frameBitrate(width, height, fps),
        bitrateMode: 'variable',
        latencyMode: 'quality',
      };
      try {
        const support = await VideoEncoder.isConfigSupported(config);
        if (support.supported) return support.config ?? config;
      } catch { /* try the next */ }
    }
    throw new Error(`Machinima: this browser cannot encode ${width}x${height} video`);
  }

  private config: VideoEncoderConfig | null = null;

  /**
   * Pick the codec for the canvas as it is now (call after the output size is
   * set, before the countdown), so `start` can begin on the exact frame.
   */
  async prepare(fps = 60, audioSeconds: number | null = null): Promise<void> {
    const canvas = GpuAreaView.instance?.canvas;
    if (!canvas) throw new Error('Machinima: no game canvas to record (is the GPU view on?)');
    this.config = await MachinimaFrameRecorder.pickConfig(canvas.width & ~1, canvas.height & ~1, fps);
    this.audioPrepared = false;
    this.audio.discard();
    if (audioSeconds && audioSeconds > 0 && MachinimaAudioCapture.canCapture()) {
      try {
        await this.audio.prepare(audioSeconds);
        this.audioPrepared = true;
      } catch (error) {
        console.warn('Machinima: recording without audio', error);
      }
    }
  }

  /** Start stepping the game and encoding its frames; the frame drawn this tick is the first. */
  start(fps = 60): void {
    if (this.recording) return;
    const config = this.config;
    if (!config) throw new Error('Machinima: frame recorder was not prepared');
    const canvas = GpuAreaView.instance?.canvas;
    if (!canvas) throw new Error('Machinima: no game canvas to record (is the GPU view on?)');
    const width = config.width, height = config.height;
    if ((canvas.width & ~1) !== width || (canvas.height & ~1) !== height) {
      throw new Error(`Machinima: the canvas changed size to ${canvas.width}x${canvas.height} after the recorder was prepared for ${width}x${height}`);
    }
    this.parts = [];
    this.frames = 0;
    this.fps = fps;
    this.size = [width, height];
    this.fourcc = config.codec.startsWith('vp8') ? 'VP80' : 'VP90';
    this.error = null;
    const parts = this.parts;
    const encoder = new VideoEncoder({
      output: (chunk) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        const index = Math.round((chunk.timestamp * fps) / 1e6);
        parts.push(ivfFrameHeader(data.byteLength, index), data);
      },
      error: (error) => { this.error = error; console.error('Machinima: frame encoder failed', error); },
    });
    encoder.configure(config);
    this.encoder = encoder;
    this.startedAt = performance.now();
    if (this.audioPrepared) {
      try {
        this.audio.start(fps);
      } catch (error) {
        console.warn('Machinima: recording without audio', error);
        this.audio.discard();
      }
    }
    GameLoop.fixedDelta = 1 / fps;
    // Also wait for a playing movie's decoder, so its frames and sound keep up with the take.
    GameLoop.holdTick = () => (this.encoder?.encodeQueueSize ?? 0) > MAX_QUEUE || this.audio.busy
      || !!VideoManager.bikObject?.decodeBehind;
    GameStateEvents.addEventListener('afterRender', this.capture);
  }

  /** Runs after each tick's draw: encode the frame just presented. */
  private capture = (): void => {
    const encoder = this.encoder;
    const canvas = GpuAreaView.instance?.canvas;
    if (!encoder || !canvas || encoder.state !== 'configured') return;
    const step = 1e6 / this.fps;
    let frame: VideoFrame;
    try {
      const [width, height] = this.size;
      frame = new VideoFrame(canvas, {
        timestamp: Math.round(this.frames * step), duration: Math.round(step),
        visibleRect: { x: 0, y: 0, width, height },
      });
    } catch (error) {
      this.error = error;
      return;
    }
    try {
      encoder.encode(frame, { keyFrame: this.frames % (this.fps * 2) === 0 });
      this.frames++;
    } finally {
      frame.close();
    }
    // Render the sound up to the next frame before the game steps again.
    this.audio.advance(this.frames - 1);
  };

  private release(): void {
    GameStateEvents.removeEventListener('afterRender', this.capture);
    GameLoop.fixedDelta = null;
    GameLoop.holdTick = null;
  }

  /** Stop, finish encoding and gather the take (null when nothing was recorded). */
  async stop(name = 'take'): Promise<MachinimaTake | null> {
    const encoder = this.encoder;
    this.config = null;
    this.audioPrepared = false;
    if (!encoder) { this.audio.discard(); return null; }
    this.encoder = null;
    this.release();
    // Hand the sound back to the live game now (the game is back in real time).
    const audio = this.audio.active ? this.audio.stop(this.frames) : null;
    if (!audio) this.audio.discard();
    try {
      if (encoder.state === 'configured') await encoder.flush();
    } catch (error) {
      this.error ??= error;
    }
    try { encoder.close(); } catch { /* already closed */ }
    if (this.error) console.warn('Machinima: frame take had an error', this.error);
    let takeAudio: MachinimaTake['audio'];
    try {
      takeAudio = (await audio) ?? undefined;
    } catch (error) {
      console.warn("Machinima: the take's audio could not be finished", error);
    }
    if (!this.frames) return null;
    const [width, height] = this.size;
    const blob = new Blob([ivfHeader(this.fourcc, width, height, this.fps, this.frames), ...this.parts] as BlobPart[], { type: 'video/x-ivf' });
    this.parts = [];
    const id = nextTakeId++;
    return {
      id, name: `${name}-${id}`, blob, url: URL.createObjectURL(blob), mimeType: 'video/x-ivf',
      seconds: this.frames / this.fps, createdAt: Date.now(),
      wallSeconds: (performance.now() - this.startedAt) / 1000,
      audio: takeAudio,
    };
  }
}
