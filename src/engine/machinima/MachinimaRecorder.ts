import { GpuAreaView } from "@engine/render/gpu/GpuAreaView";
import { AudioEngine } from "@engine/audio/AudioEngine";
import type { MachinimaTakeAudio } from "@engine/machinima/MachinimaAudioCapture";

/**
 * Records the game's WebGPU canvas (and, when it can, the game's audio) to a
 * WebM file with MediaRecorder.
 *
 * @file MachinimaRecorder.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface MachinimaTake {
  id: number;
  name: string;
  blob: Blob;
  url: string;
  mimeType: string;
  /** Seconds of video (for a real-time take, the wall clock). */
  seconds: number;
  /** For a frame-by-frame take, how long it took to record. */
  wallSeconds?: number;
  /** For a frame-by-frame take, its sound as a WAV starting on the first frame. */
  audio?: MachinimaTakeAudio;
  createdAt: number;
}

/** File extension for a take's video. */
export function takeExtension(take: Pick<MachinimaTake, 'mimeType'>): string {
  return take.mimeType.includes('ivf') ? 'ivf' : 'webm';
}

/**
 * The ffmpeg command that turns a saved frame-by-frame take into one WebM:
 * the VP8/VP9 video copied as it is, the WAV beside it (when the take has
 * sound) encoded to Opus. Run it in the folder the take was saved to, with
 * the names Save to disk gives. Null for a WebM take, which is one file
 * already.
 */
export function takeFfmpegCommand(take: Pick<MachinimaTake, 'name' | 'mimeType' | 'audio'>): string | null {
  if (takeExtension(take) !== 'ivf') return null;
  const video = `"${take.name}.ivf"`;
  const out = `"${take.name}.webm"`;
  if (!take.audio) return `ffmpeg -i ${video} -c:v copy ${out}`;
  return `ffmpeg -i ${video} -i "${take.name}.wav" -map 0:v -map 1:a -c:v copy -c:a libopus -b:a 192k ${out}`;
}

const MIME_TYPES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp9',
  'video/webm;codecs=vp8,opus',
  'video/webm;codecs=vp8',
  'video/webm',
];

export function pickMimeType(): string {
  const supported = typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function';
  if (!supported) return 'video/webm';
  return MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type)) ?? 'video/webm';
}

/** Bits per second for a canvas of this size at this frame rate (about 0.15 bits a pixel a frame, 8-60 Mbit/s). */
export function videoBitrate(width: number, height: number, fps: number): number {
  return Math.round(Math.min(60e6, Math.max(8e6, width * height * fps * 0.15)));
}

let nextTakeId = 1;

export class MachinimaRecorder {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private startedAt = 0;
  private audioTap: { node: MediaStreamAudioDestinationNode; sources: AudioNode[] } | null = null;
  private stopping: Promise<MachinimaTake | null> | null = null;

  get recording(): boolean {
    return !!this.recorder && this.recorder.state !== 'inactive';
  }

  static canRecord(): boolean {
    return typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement !== 'undefined' && 'captureStream' in HTMLCanvasElement.prototype;
  }

  /** Start recording the canvas now. The canvas is looked up each time, so a view rebuilt after device loss is found. */
  start(fps = 60, withAudio = true): void {
    if (this.recording) return;
    const canvas = GpuAreaView.instance?.canvas;
    if (!canvas) throw new Error('Machinima: no game canvas to record (is the GPU view on?)');
    const stream = canvas.captureStream(fps);
    if (withAudio) this.attachAudio(stream);
    const mimeType = pickMimeType();
    const chunks: Blob[] = [];
    this.chunks = chunks;
    const recorder = new MediaRecorder(stream, {
      mimeType,
      videoBitsPerSecond: videoBitrate(canvas.width, canvas.height, fps),
      audioBitsPerSecond: 192_000,
    });
    recorder.ondataavailable = (event) => { if (event.data?.size) chunks.push(event.data); };
    this.recorder = recorder;
    this.startedAt = performance.now();
    // Chunk every second so a long take does not hold everything in one buffer until the end.
    recorder.start(1000);
  }

  /** Stop and gather the take (null when nothing was recorded). */
  stop(name = 'take'): Promise<MachinimaTake | null> {
    if (this.stopping) return this.stopping;
    const recorder = this.recorder;
    if (!recorder || recorder.state === 'inactive') return Promise.resolve(null);
    // Everything this take needs is captured now, so a new take may start before it finishes.
    const chunks = this.chunks;
    const startedAt = this.startedAt;
    const audioTap = this.audioTap;
    this.recorder = null;
    this.audioTap = null;
    const stopping = new Promise<MachinimaTake | null>((resolve) => {
      recorder.onstop = () => {
        const seconds = (performance.now() - startedAt) / 1000;
        const mimeType = recorder.mimeType || 'video/webm';
        const blob = new Blob(chunks, { type: mimeType });
        MachinimaRecorder.detachAudio(audioTap);
        recorder.stream.getTracks().forEach((track) => track.stop());
        if (this.stopping === stopping) this.stopping = null;
        if (!blob.size) { resolve(null); return; }
        const id = nextTakeId++;
        resolve({ id, name: `${name}-${id}`, blob, url: URL.createObjectURL(blob), mimeType, seconds, createdAt: Date.now() });
      };
      recorder.stop();
    });
    this.stopping = stopping;
    return stopping;
  }

  /** Tee every bus that reaches the speakers (dry SFX/VO, reverb return, music, movie, GUI, what the sequence adds) into the recording. */
  private attachAudio(stream: MediaStream): void {
    try {
      const engine = AudioEngine.GetAudioEngine() as unknown as {
        audioCtx?: AudioContext;
        dryOutputGain?: AudioNode;
        reverbEngine?: { getOutput?: () => AudioNode };
      };
      const ctx = engine?.audioCtx;
      if (!ctx || typeof ctx.createMediaStreamDestination !== 'function') return;
      const channels = AudioEngine as unknown as Record<string, { getGainNode?: () => AudioNode } | undefined>;
      const sources = [
        engine.dryOutputGain,
        engine.reverbEngine?.getOutput?.(),
        channels.musicChannel?.getGainNode?.(),
        channels.movieChannel?.getGainNode?.(),
        channels.guiChannel?.getGainNode?.(),
        channels.addedChannel?.getGainNode?.(),
      ].filter((node): node is AudioNode => !!node);
      if (!sources.length) return;
      const node = ctx.createMediaStreamDestination();
      for (const source of sources) source.connect(node);
      for (const track of node.stream.getAudioTracks()) stream.addTrack(track);
      this.audioTap = { node, sources };
    } catch (error) {
      console.warn('Machinima: recording without audio', error);
    }
  }

  private static detachAudio(tap: { node: MediaStreamAudioDestinationNode; sources: AudioNode[] } | null): void {
    if (!tap) return;
    for (const source of tap.sources) {
      try { source.disconnect(tap.node); } catch { /* already gone */ }
    }
  }
}

/** Offer a take as a file: a save dialog in Electron, else a browser download. */
export async function saveTake(take: MachinimaTake): Promise<void> {
  const ext = takeExtension(take);
  const fileName = `${take.name}.${ext}`;
  const win = globalThis as unknown as {
    dialog?: { showSaveDialog?: (opts: unknown) => Promise<{ canceled?: boolean; filePath?: string }> };
    fs?: { writeFile?: (path: string, data: Uint8Array, cb?: (err: unknown) => void) => unknown };
    document?: Document;
  };
  if (win.dialog?.showSaveDialog && win.fs?.writeFile) {
    const result = await win.dialog.showSaveDialog({ defaultPath: fileName, filters: [{ name: ext === 'ivf' ? 'IVF video' : 'WebM video', extensions: [ext] }] });
    if (result?.canceled || !result?.filePath) return;
    const write = async (path: string, blob: Blob) => {
      const data = new Uint8Array(await blob.arrayBuffer());
      await new Promise<void>((resolve, reject) => {
        const ret = win.fs!.writeFile!(path, data, (err) => (err ? reject(err) : resolve()));
        if (ret && typeof (ret as Promise<void>).then === 'function') (ret as Promise<void>).then(resolve, reject);
      });
    };
    await write(result.filePath, take.blob);
    // The sound goes beside the video, with the same name.
    if (take.audio) await write(result.filePath.replace(/\.[^./\\]*$/, '') + '.wav', take.audio.blob);
    return;
  }
  const doc = win.document;
  if (!doc) return;
  const files: [string, string][] = [[take.url, fileName]];
  if (take.audio) files.push([take.audio.url, `${take.name}.wav`]);
  for (const [href, download] of files) {
    const link = doc.createElement('a');
    link.href = href;
    link.download = download;
    doc.body.appendChild(link);
    link.click();
    link.remove();
  }
}
