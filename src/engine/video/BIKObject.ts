import { AudioEngine } from "@engine/audio/AudioEngine";
import { AudioEngineChannel } from "@core/enums/audio/AudioEngineChannel";
import { BinkWorkerHeader, OutputFormat, WorkerRequest, WorkerResponse } from "@engine/workers/binkWorker";
import { YUVFrame } from "@engine/video/BinkVideoDecoder";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { moveSource, startSource } from "@engine/audio/audioSourceTiming";

type DecodedAudioPacket = {
  pcm: ArrayBuffer[];
  sampleRate: number;
  channels: number;
  sampleCount: number;
  frameLen: number;
  overlapLen: number;
  isFirst: boolean;
  ptsSamples: number;
};

/**
 * BIKObject class.
 * Decodes and streams BIK video/audio. Does not own any renderer state;
 * VideoManager owns planes and textures and pulls current frame via getCurrentFrame.
 *
 * @file BIKObject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class BIKObject {
  file: string;
  width: number;
  height: number;
  fps: number;
  /** The context the movie's sound is scheduled on (the capture context during a frame-by-frame take). */
  audioCtx: BaseAudioContext | null = null;
  onComplete: Function;
  /** Called when BIK header is ready (width, height known); VideoManager uses this to init textures. */
  onReady: ((width: number, height: number) => void) | undefined;
  hasAudio: boolean = true;
  audio_nodes: AudioBufferSourceNode[] = [];
  /** Stream time 0 in audio context time; set from first buffer PTS so video and audio share the same clock. */
  audioStartTime: number = 0;
  /** True once the first audio buffer has set audioStartTime (which may be 0 or negative). */
  audioStarted: boolean = false;
  /** Highest frame index the worker has returned (frames come back in order). */
  decodedThrough: number = -1;
  playbackPosition: number = 0;
  isPlaying: boolean;
  disposed: boolean;
  worker: Worker | null;
  workerReady: boolean;
  header: BinkWorkerHeader | null;
  frameBuffer: Map<number, YUVFrame>;
  nextFrameToRequest: number;
  decodeInFlight: number;
  lastDisplayedFrameIndex: number;
  /** Last YUV frame we decided to display; VideoManager reads this in update. */
  lastDisplayedYuv: YUVFrame | null;

  private static readonly FRAME_BUFFER_MAX = 8;
  private static readonly MAX_DECODE_IN_FLIGHT = 4;
  /** Frames asked for at once on the way to a sought one. */
  private static readonly MAX_SEEK_IN_FLIGHT = 32;
  /** Seconds before a sought frame whose sound is kept: packets run ahead of the picture. */
  private static readonly SEEK_AUDIO_LEAD = 2;

  /** Held by pause(). The game never pauses its movies; the Forge player does. */
  paused: boolean = false;
  /** The frame being decoded towards after seek(), or -1. */
  private seekFrame: number = -1;
  /** Counts the seeks, so frames asked for before one are told apart from those after. */
  private decodeTurn: number = 0;
  /** Sound that is due after the held clock's position, with when it plays in the movie. */
  private heldAudio: { buffer: AudioBuffer; at: number }[] = [];
  private audioNodeTimes = new WeakMap<AudioBufferSourceNode, number>();
  private volume: number = 1;
  private volumeNode: GainNode | null = null;
  /** The movie can't be read, or a frame of it can't. */
  onError: ((message: string) => void) | undefined;
  private failInit: ((error: Error) => void) | undefined;

  /** Seconds of decoded frames a frame-by-frame take keeps ahead of the movie clock. */
  private static readonly CAPTURE_LOOKAHEAD = 0.25;

  /**
   * Creates a BIKObject. Initializes frame/audio state and worker-related fields; actual worker is created in play.
   */
  constructor(){

    this.width = 640;
    this.height = 480;
    this.fps = 29.97;
    this.isPlaying = false;
    this.disposed = false;
    this.audio_nodes = [];
    this.audioStartTime = 0;
    this.worker = null;
    this.workerReady = false;
    this.header = null;
    this.frameBuffer = new Map();
    this.nextFrameToRequest = 0;
    this.decodeInFlight = 0;
    this.lastDisplayedFrameIndex = -1;
    this.lastDisplayedYuv = null;
  }

  /**
   * Returns the last displayed YUV frame for VideoManager to upload to textures.
   * Called each frame by VideoManager; may be null if no frame is ready yet.
   */
  getCurrentFrame(): YUVFrame | null {
    return this.lastDisplayedYuv;
  }

  /**
   * Loads a BIK file from the game filesystem (Movies/{file}.bik) and returns its ArrayBuffer.
   * @param file - Resource name without extension (e.g. "logo" for logo.bik).
   */
  private async loadBikFile(file: string): Promise<ArrayBuffer> {
    const buffer = await GameFileSystem.readFile(`Movies/${file}.bik`);
    return buffer.buffer as ArrayBuffer;
  }

  /**
   * Spawns the Bink worker, transfers the file buffer, and waits for a 'ready' response with header.
   * Sets up onmessage/onerror and clears frame buffer state. Resolves when workerReady and header are set.
   */
  private initializeWorker(buffer: ArrayBuffer): Promise<void> {
    return new Promise((resolve, reject) => {
      const worker = new Worker('../bink-worker.js', { type: 'module' });
      this.worker = worker;
      this.failInit = (error) => {
        if (this.worker === worker) {
          worker.terminate();
          this.worker = null;
        }
        reject(error);
      };
      this.workerReady = false;
      this.header = null;
      this.frameBuffer.clear();
      this.nextFrameToRequest = 0;
      this.decodeInFlight = 0;
      this.lastDisplayedFrameIndex = -1;

      this.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
        this.handleWorkerMessage(e.data);
      };

      this.worker.onerror = (error) => {
        const failure = new Error(`Worker error: ${error.message}`);
        if (this.worker === worker && !this.workerReady) this.failInit?.(failure);
        else reject(failure);
      };

      // Send init message
      const initMessage: WorkerRequest = { type: 'init', buffer };
      this.worker.postMessage(initMessage, [buffer]);

      // Wait for ready message
      const checkReady = () => {
        // Stopped, or playing something else, before this one was ready.
        if (this.worker !== worker) return;
        if (this.workerReady && this.header) {
          resolve();
        } else {
          setTimeout(checkReady, 10);
        }
      };
      checkReady();
    });
  }

  /**
   * Handles all messages from the Bink worker: 'ready' (apply header, dimensions, fps), 'frame' (push video YUV, schedule audio by PTS), 'error' (log and decrement decodeInFlight).
   * No-op if this.disposed.
   */
  private handleWorkerMessage(message: WorkerResponse): void {
    if (this.disposed) return;

    switch (message.type) {
      case 'ready':
        this.workerReady = true;
        this.header = message.header;
        this.width = message.header.width;
        this.height = message.header.height;
        this.fps = message.header.fpsNum / message.header.fpsDen;
        this.hasAudio = message.header.audioTracks.length > 0;
        this.onReady?.(this.width, this.height);
        break;

      case 'frame':
        if ((message.turn ?? 0) !== this.decodeTurn) break;
        this.decodeInFlight = Math.max(0, this.decodeInFlight - 1);
        this.decodedThrough = Math.max(this.decodedThrough, message.frameIndex);

        if (message.video && 'yuv' in message.video) {
          this.pushFrameToBuffer(message.frameIndex, message.video.yuv);
        }
        if (message.audio) {
          this.handleAudioData(message.frameIndex, message.audio);
        }
        if (message.frameIndex === this.seekFrame) this.finishSeek();

        break;

      case 'error':
        if ((message.turn ?? 0) !== this.decodeTurn) break;
        console.error('Bink worker error:', message.message);
        this.decodeInFlight = Math.max(0, this.decodeInFlight - 1);
        this.onError?.(message.message);
        if (!this.workerReady) this.failInit?.(new Error(message.message));
        else if (message.frameIndex === this.seekFrame) this.finishSeek();
        break;
    }
  }

  /**
   * Adds a decoded YUV frame to the frame buffer by index.
   * Prunes frames already displayed and enforces FRAME_BUFFER_MAX by dropping the oldest displayed frame when over capacity.
   */
  private pushFrameToBuffer(frameIndex: number, yuv: YUVFrame): void {
    const frameCount = this.header?.frameCount ?? 0;
    if (frameIndex < 0 || frameIndex >= frameCount) return;

    this.frameBuffer.set(frameIndex, yuv);

    // Prune: drop frames we've already displayed
    for (const idx of this.frameBuffer.keys()) {
      if (idx < this.lastDisplayedFrameIndex) this.frameBuffer.delete(idx);
    }
    // Cap size: only drop frames we've already displayed (never drop frame we haven't shown yet)
    while (this.frameBuffer.size > BIKObject.FRAME_BUFFER_MAX) {
      const candidates = [...this.frameBuffer.keys()].filter(idx => idx < this.lastDisplayedFrameIndex);
      if (candidates.length === 0) break;
      const oldest = Math.min(...candidates);
      this.frameBuffer.delete(oldest);
    }
  }

  /**
   * Loads and plays a BIK movie: loads file, initializes worker, mutes other channels and unmutes MOVIE, resets playback state, and kicks off initial decode requests.
   * Calls onReady when header is available; calls onComplete when playback reaches the end or on error.
   * @param file - BIK resource name without extension.
   */
  async play(file: string = '', onComplete?: Function, onReady?: (width: number, height: number) => void) {
    if (!file || this.disposed) return;

    this.file = file;
    this.onReady = onReady;
    this.stop();
    this.onComplete = onComplete;

    AudioEngine.Mute(AudioEngineChannel.ALL);
    AudioEngine.Unmute(AudioEngineChannel.MOVIE);

    try {
      const buffer = await this.loadBikFile(file);
      await this.initializeWorker(buffer);

      this.audioCtx = AudioEngine.GetAudioEngine().audioCtx;
      AudioEngine.GetAudioEngine().contextClients.add(this);
      this.audio_nodes = [];
      this.audioStartTime = 0;
      this.audioStarted = false;
      this.decodedThrough = -1;
      this.playbackPosition = 0;
      this.frameBuffer.clear();
      this.nextFrameToRequest = 0;
      this.decodeInFlight = 0;
      this.lastDisplayedFrameIndex = -1;
      this.lastDisplayedYuv = null;

      this.isPlaying = true;

      // Kick off initial decode requests so frames are buffered before first update
      const frameCount = this.header?.frameCount ?? 0;
      for (let i = 0; i < Math.min(BIKObject.MAX_DECODE_IN_FLIGHT, frameCount); i++) {
        this.requestDecode(this.nextFrameToRequest);
        this.nextFrameToRequest++;
      }

    } catch (error) {
      console.error('Failed to play BIK file:', error);
      if (this.onComplete) {
        this.onComplete();
      }
    }
  }

  /**
   * Plays a BIK movie from an in-memory buffer (e.g. Forge editor). Same as play but skips loading from filesystem.
   * @param buffer - Full BIK file contents (ArrayBuffer).
   */
  async playFromBuffer(buffer: ArrayBuffer, onComplete?: Function, onReady?: (width: number, height: number) => void): Promise<void> {
    if (!buffer || this.disposed) return;

    this.onReady = onReady;
    this.stop();
    this.onComplete = onComplete;

    AudioEngine.Mute(AudioEngineChannel.ALL);
    AudioEngine.Unmute(AudioEngineChannel.MOVIE);

    try {
      await this.initializeWorker(buffer);
      this.audioCtx = AudioEngine.GetAudioEngine().audioCtx;
      AudioEngine.GetAudioEngine().contextClients.add(this);
      this.audio_nodes = [];
      this.audioStartTime = 0;
      this.audioStarted = false;
      this.decodedThrough = -1;
      this.playbackPosition = 0;
      this.frameBuffer.clear();
      this.nextFrameToRequest = 0;
      this.decodeInFlight = 0;
      this.lastDisplayedFrameIndex = -1;
      this.lastDisplayedYuv = null;
      this.isPlaying = true;
      const frameCount = this.header?.frameCount ?? 0;
      for (let i = 0; i < Math.min(BIKObject.MAX_DECODE_IN_FLIGHT, frameCount); i++) {
        this.requestDecode(this.nextFrameToRequest);
        this.nextFrameToRequest++;
      }
    } catch (error) {
      console.error('Failed to play BIK from buffer:', error);
      if (this.onComplete) this.onComplete();
    }
  }

  /**
   * Stops playback: unmutes other channels, mutes MOVIE, sets isPlaying false, terminates the worker, clears frame buffer and decode state, and stops/disconnects all scheduled audio nodes.
   */
  stop(){
    AudioEngine.Unmute(AudioEngineChannel.ALL);
    AudioEngine.Mute(AudioEngineChannel.MOVIE);

    this.isPlaying = false;
    this.releaseHold();
    AudioEngine.GetAudioEngine()?.contextClients?.delete(this);

    // Stop worker
    if (this.worker) {
      this.worker.postMessage({ type: 'stop' } as WorkerRequest);
      this.worker.terminate();
      this.worker = null;
    }

    this.workerReady = false;
    this.header = null;
    this.frameBuffer.clear();
    this.nextFrameToRequest = 0;
    this.decodeInFlight = 0;

    // Stop and disconnect all scheduled/playing audio nodes so skip/stop mutes immediately
    while (this.audio_nodes.length) {
      const node = this.audio_nodes.shift()!;
      try { node.stop(0); } catch (_) { /* already stopped */ }
      node.disconnect();
      node.buffer = null;
    }
  }

  /**
   * Schedules one decoded audio buffer at its PTS-derived time (demuxer PTS in samples).
   * On the first buffer, sets audioStartTime so stream time 0 aligns with the demuxer timeline; video uses the same clock.
   * Skips scheduling if start time is more than 1ms in the past to avoid overlap. Creates a BufferSource, connects to movie channel, and starts at startTime.
   */
  private handleAudioData(_frameIndex: number, audio: DecodedAudioPacket): void {
    if (audio.pcm.length === 0 || audio.sampleRate <= 0 || audio.sampleCount <= 0) return;

    const audioCtx = AudioEngine.GetAudioEngine().audioCtx;
    if (this.audioCtx !== audioCtx) this.rebindContext();
    const buffer = audioCtx.createBuffer(audio.channels, audio.sampleCount, audio.sampleRate);
    for (let channel = 0; channel < audio.channels; channel++) {
      buffer.copyToChannel(new Float32Array(audio.pcm[channel]), channel, 0);
    }

    if (this.held) {
      this.heldAudio.push({ buffer, at: audio.ptsSamples / audio.sampleRate });
      return;
    }

    const currentTime = audioCtx.currentTime;
    if (!this.audioStarted) {
      this.audioStarted = true;
      this.audioStartTime = currentTime - audio.ptsSamples / audio.sampleRate;
    }
    const startTime = this.audioStartTime + audio.ptsSamples / audio.sampleRate;
    const pastTolerance = 0.001;
    if (startTime < currentTime - pastTolerance) return;

    this.startAudio(buffer, startTime, 0);
  }

  /** Queue a buffer of movie sound, from `offset` seconds into it. */
  private startAudio(buffer: AudioBuffer, startTime: number, offset: number): void {
    const node = AudioEngine.GetAudioEngine().audioCtx.createBufferSource();
    node.buffer = buffer;
    node.loop = false;
    node.connect(this.audioDestination());
    node.onended = this.onAudioNodeEnded;
    startSource(node, startTime, offset);
    this.audioNodeTimes.set(node, startTime - offset - this.audioStartTime);
    this.audio_nodes.push(node);
  }

  /** Show the movie without its own sound. */
  silent: boolean = false;

  /** Where the movie's sound goes: the movie channel, through its own volume once one is set. */
  private audioDestination(): AudioNode {
    const channel = AudioEngine.movieChannel.getGainNode();
    if (this.volume === 1 && !this.silent && !this.volumeNode) return channel;
    if (!this.volumeNode || this.volumeNode.context !== channel.context) {
      this.volumeNode?.disconnect();
      this.volumeNode = channel.context.createGain();
      this.volumeNode.connect(channel);
    }
    this.volumeNode.gain.value = this.silent ? 0 : this.volume;
    return this.volumeNode;
  }

  /** This movie's own volume, 0 to 1, on top of the movie channel's. */
  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, Number(volume) || 0));
    const hadNode = !!this.volumeNode;
    if (!this.audio_nodes.length && !hadNode) return;
    const destination = this.audioDestination();
    if (hadNode) return;
    for (const node of this.audio_nodes) {
      node.disconnect();
      node.connect(destination);
    }
  }

  /** The clock stands still: paused, or on the way to a sought frame. */
  private get held(): boolean {
    return this.paused || this.seekFrame >= 0;
  }

  get seeking(): boolean {
    return this.seekFrame >= 0;
  }

  /** Hold the movie where it is, sound and picture. */
  pause(): void {
    if (this.disposed || !this.isPlaying || this.paused) return;
    this.holdAudio();
    this.paused = true;
    AudioEngine.Unmute(AudioEngineChannel.ALL);
  }

  /** Play on from where it was paused. */
  resume(): void {
    if (this.disposed || !this.isPlaying || !this.paused) return;
    AudioEngine.Mute(AudioEngineChannel.ALL);
    AudioEngine.Unmute(AudioEngineChannel.MOVIE);
    this.paused = false;
    if (!this.held) this.startClock();
  }

  /**
   * Go to a time in the movie, and stay paused there or play on. Each picture
   * is built on the one before, so the decoder runs through every frame up to
   * it: from where it is for a later one, else from the start.
   */
  seek(seconds: number): void {
    if (this.disposed || !this.isPlaying || !this.workerReady || !this.header?.frameCount) return;
    const frame = Math.max(0, Math.min(this.header.frameCount - 1, Math.floor((Number(seconds) || 0) * this.fps)));
    this.holdAudio();
    this.heldAudio = [];
    this.decodeTurn++;
    this.decodeInFlight = 0;
    this.decodedThrough = -1;
    this.frameBuffer.clear();
    this.lastDisplayedFrameIndex = -1;
    this.playbackPosition = frame / this.fps;
    // Going on from a frame inside the lead would miss sound already passed.
    const lead = Math.ceil(BIKObject.SEEK_AUDIO_LEAD * this.fps);
    if (this.nextFrameToRequest > Math.max(0, frame - lead)) {
      this.worker?.postMessage({ type: 'rewind' } as WorkerRequest);
      this.nextFrameToRequest = 0;
    }
    this.seekFrame = frame;
    this.feedDecoder();
  }

  private finishSeek(): void {
    this.seekFrame = -1;
    this.showDueFrame();
    if (!this.held) this.startClock();
  }

  /** Take back the queued sound, keeping when it is due. */
  private holdAudio(): void {
    if (this.held) return;
    if (this.audioStarted && this.audioCtx && this.hasAudio) {
      if (this.audioCtx !== AudioEngine.GetAudioEngine().audioCtx) this.rebindContext();
      this.playbackPosition = Math.max(0, this.audioCtx.currentTime - this.audioStartTime);
    }
    for (const node of this.audio_nodes) {
      const buffer = node.buffer;
      const at = this.audioNodeTimes.get(node);
      if (buffer && at !== undefined) this.heldAudio.push({ buffer, at });
      node.onended = null;
      try { node.stop(0); } catch (_) { /* already stopped */ }
      node.disconnect();
    }
    this.audio_nodes = [];
  }

  /** Run the clock on from the held position, with the sound that is due after it. */
  private startClock(): void {
    const ctx = AudioEngine.GetAudioEngine().audioCtx;
    const held = this.heldAudio;
    this.heldAudio = [];
    // Held before any sound arrived: the first packet starts the clock, as ever.
    if (!held.length && !this.audioStarted && this.playbackPosition === 0) return;
    this.audioCtx = ctx;
    this.audioStarted = true;
    this.audioStartTime = ctx.currentTime - this.playbackPosition;
    for (const { buffer, at } of held) {
      const passed = this.playbackPosition - at;
      if (passed >= buffer.duration) continue;
      this.startAudio(buffer, this.audioStartTime + Math.max(at, this.playbackPosition), Math.max(0, passed));
    }
  }

  private releaseHold(): void {
    this.paused = false;
    this.seekFrame = -1;
    this.decodeTurn = 0;
    this.heldAudio = [];
  }

  /** A movie audio buffer finished (or was stopped): let it go. */
  private onAudioNodeEnded = (event: Event): void => {
    const node = event.target as AudioBufferSourceNode;
    node.buffer = null;
    node.disconnect();
    const i = this.audio_nodes.indexOf(node);
    if (i >= 0) this.audio_nodes.splice(i, 1);
  };

  /**
   * The audio engine moved its sound to another context (a frame-by-frame
   * take starting or ending): move the queued movie audio across and keep the
   * movie clock where it was, so picture and sound stay together.
   */
  rebindContext(): void {
    const ctx = AudioEngine.GetAudioEngine().audioCtx;
    const old = this.audioCtx;
    if (!old || old === ctx) { this.audioCtx = ctx; return; }
    this.audioStartTime += ctx.currentTime - old.currentTime;
    this.audioCtx = ctx;
    const destination = this.audioDestination();
    this.audio_nodes = this.audio_nodes.map((node) => {
      const moved = moveSource(node, destination);
      const at = this.audioNodeTimes.get(node);
      if (at !== undefined) this.audioNodeTimes.set(moved, at);
      return moved;
    });
  }

  /**
   * True while a frame-by-frame take should wait for the decoder: the frames
   * (and the sound that comes with them) for the next quarter second aren't
   * back yet. Real-time playback never waits.
   */
  get decodeBehind(): boolean {
    if (!this.isPlaying || this.held || !this.workerReady || !this.header) return false;
    const frameCount = this.header.frameCount;
    if (frameCount === 0) return false;
    const needed = Math.min(frameCount - 1, Math.floor((Math.max(0, this.playbackPosition) + BIKObject.CAPTURE_LOOKAHEAD) * this.fps));
    if (this.decodedThrough >= needed) return false;
    // The game isn't ticking while it waits, so ask for the frames from here.
    this.feedDecoder();
    return true;
  }

  /**
   * Requests a single frame decode from the worker (fire-and-forget). The decoded frame will appear in frameBuffer when the worker replies with a 'frame' message.
   * Increments decodeInFlight; worker response decrements it. No-op if worker not ready or frameIndex out of range.
   */
  private requestDecode(frameIndex: number, outputFormat: OutputFormat = 'yuv'): void {
    if (!this.worker || !this.workerReady || !this.header) return;
    if (frameIndex < 0 || frameIndex >= this.header.frameCount) return;

    this.decodeInFlight++;
    this.worker.postMessage({
      type: 'decode',
      frameIndex,
      outputFormat,
      turn: this.decodeTurn,
    } as WorkerRequest);
  }

  /**
   * Per-frame update: advances playback position from audio clock (when audio has started) or delta (no-audio / pre-audio), mutes/unmutes channels, picks display frame from frameBuffer by playback time, prunes passed frames, requests more decodes to keep buffer fed, and stops + calls onComplete when past the last frame.
   * @param delta - Time in seconds since last update; used only when there is no audio or before the first audio buffer.
   */
  update(delta = 0): void {
    if (this.disposed || !this.isPlaying || !this.workerReady || !this.header) return;

    if (this.held) {
      if (this.seeking) this.feedDecoder();
      else this.showDueFrame();
      return;
    }

    // Use same clock as audio when we've started streaming so video and audio stay in sync
    if (this.audioStarted && this.audioCtx && this.hasAudio) {
      if (this.audioCtx !== AudioEngine.GetAudioEngine().audioCtx) this.rebindContext();
      this.playbackPosition = this.audioCtx.currentTime - this.audioStartTime;
    } else if (!this.hasAudio) {
      this.playbackPosition += delta;
    }

    const frameCount = this.header?.frameCount ?? 0;

    // AudioEngine.Mute(AudioEngineChannel.ALL);
    // AudioEngine.Unmute(AudioEngineChannel.MOVIE);

    if (frameCount === 0) return;

    this.showDueFrame();

    // End of video: we've passed the last frame
    if (this.playbackPosition * this.fps >= frameCount) {
      this.stop();
      if (this.onComplete) {
        this.onComplete();
        this.onComplete = undefined;
      }
      return;
    }

    this.feedDecoder();
  }

  /** Take the picture for the playback position from the buffer, and drop the ones before it. */
  private showDueFrame(): void {
    const frameCount = this.header?.frameCount ?? 0;
    if (frameCount === 0) return;

    // Which frame we should be showing based on playback time
    const displayFrameIndex = Math.min(
      Math.floor(this.playbackPosition * this.fps + 1e-6),
      frameCount - 1
    );

    // Display frame from buffer: use exact index if available, else latest we have that's <= displayFrameIndex
    let yuv = this.frameBuffer.get(displayFrameIndex);
    if (!yuv && this.frameBuffer.size > 0) {
      const indices = [...this.frameBuffer.keys()].filter(i => i <= displayFrameIndex);
      if (indices.length > 0) {
        const best = Math.max(...indices);
        yuv = this.frameBuffer.get(best)!;
        this.lastDisplayedFrameIndex = best;
      }
    } else if (yuv) {
      this.lastDisplayedFrameIndex = displayFrameIndex;
    }
    if (yuv) {
      this.lastDisplayedYuv = yuv;
      // Prune frames we've passed
      for (const idx of this.frameBuffer.keys()) {
        if (idx < this.lastDisplayedFrameIndex) this.frameBuffer.delete(idx);
      }
    }
  }

  /** Keep the buffer fed: request more frames up to the in-flight limit. */
  private feedDecoder(): void {
    // On the way to a sought frame: up to it, sending back only the sound still to be heard.
    if (this.seeking) {
      const soundFrom = this.seekFrame - Math.ceil(BIKObject.SEEK_AUDIO_LEAD * this.fps);
      while (this.decodeInFlight < BIKObject.MAX_SEEK_IN_FLIGHT && this.nextFrameToRequest <= this.seekFrame) {
        const frame = this.nextFrameToRequest++;
        this.requestDecode(frame, frame === this.seekFrame ? 'yuv' : frame >= soundFrom ? 'audio' : 'none');
      }
      return;
    }
    const frameCount = this.header?.frameCount ?? 0;
    while (
      this.decodeInFlight < BIKObject.MAX_DECODE_IN_FLIGHT &&
      this.nextFrameToRequest < frameCount
    ) {
      this.requestDecode(this.nextFrameToRequest);
      this.nextFrameToRequest++;
    }
  }

  /**
   * Disposes the BIKObject: sets disposed, stops and terminates the worker, clears header and frame buffer, and stops/disconnects all audio nodes. VideoManager is responsible for removing planes/textures.
   */
  dispose(){

    this.disposed = true;
    this.releaseHold();
    AudioEngine.GetAudioEngine()?.contextClients?.delete(this);

    // Stop and clean up worker
    if (this.worker) {
      this.worker.postMessage({ type: 'stop' } as WorkerRequest);
      this.worker.terminate();
      this.worker = null;
    }

    this.workerReady = false;
    this.header = null;
    this.frameBuffer.clear();
    this.nextFrameToRequest = 0;
    this.decodeInFlight = 0;

    // Planes and textures are owned by VideoManager; it removes them on cleanup.

    // Stop and disconnect all scheduled/playing audio nodes
    while (this.audio_nodes.length) {
      const node = this.audio_nodes.shift()!;
      try { node.stop(0); } catch (_) { /* already stopped */ }
      node.disconnect();
      node.buffer = null;
    }

  }

}