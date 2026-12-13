/**
 * @jest-environment node
 *
 * Movie sound in a frame-by-frame take: queued movie audio moves to the
 * capture context and back without the picture losing its place, a movie that
 * starts at capture time 0 still runs its clock, and the take waits for the
 * decoder rather than outrunning it.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

class FakeParam { value = 1; }
class FakeSource {
  buffer: unknown = null;
  loop = false; loopStart = 0; loopEnd = 0;
  playbackRate = new FakeParam(); detune = new FakeParam();
  onended: ((e: Event) => void) | null = null;
  started: [number, number] | null = null;
  stopped: number | null = null;
  connectedTo: unknown = null;
  constructor(public context: FakeContext) {}
  start(when = 0, offset = 0) { this.started = [when, offset]; }
  stop(when = 0) { this.stopped = when; }
  connect(node: unknown) { this.connectedTo = node; }
  disconnect() { /* noop */ }
}
class FakeContext {
  constructor(public currentTime: number) {}
  createBufferSource() { return new FakeSource(this); }
  createBuffer(_channels: number, length: number, sampleRate: number) {
    return { duration: length / sampleRate, copyToChannel() { /* noop */ } };
  }
}

const engine: { audioCtx: FakeContext; contextClients: Set<{ rebindContext(): void }> } = {
  audioCtx: new FakeContext(50),
  contextClients: new Set(),
};
const movieBus = (ctx: FakeContext) => ({ context: ctx });
let bus = movieBus(engine.audioCtx);

jest.mock("@engine/audio/AudioEngine", () => ({
  AudioEngine: {
    GetAudioEngine: () => engine,
    Mute: () => {}, Unmute: () => {},
    get movieChannel() { return { getGainNode: () => bus }; },
  },
}));
jest.mock("@core/filesystem/GameFileSystem", () => ({ GameFileSystem: {} }));

import { BIKObject } from "@engine/video/BIKObject";

/** A movie object already past its worker setup, playing on `ctx`. */
function playing(ctx: FakeContext, frameCount = 300): BIKObject {
  const bik = new BIKObject();
  bik.audioCtx = ctx as unknown as BaseAudioContext;
  bik.header = { frameCount } as any;
  bik.workerReady = true;
  bik.isPlaying = true;
  bik.fps = 30;
  bik.hasAudio = true;
  engine.contextClients.add(bik);
  return bik;
}

/** The worker returns frame `index` with `seconds` of audio at pts `pts`. */
function deliver(bik: BIKObject, index: number, ptsSeconds: number, seconds = 1 / 30) {
  const sampleRate = 22050;
  (bik as any).handleWorkerMessage({
    type: "frame", frameIndex: index, video: null,
    audio: {
      pcm: [new ArrayBuffer(4)], channels: 1, sampleRate,
      sampleCount: Math.round(seconds * sampleRate), ptsSamples: Math.round(ptsSeconds * sampleRate),
    },
  });
}

describe("BIKObject in a frame-by-frame take", () => {
  beforeEach(() => {
    engine.audioCtx = new FakeContext(50);
    engine.contextClients.clear();
    bus = movieBus(engine.audioCtx);
  });

  it("runs its clock when the first sound lands at capture time 0", () => {
    const offline = new FakeContext(0);
    engine.audioCtx = offline;
    bus = movieBus(offline);
    const bik = playing(offline);
    deliver(bik, 0, 0);
    deliver(bik, 1, 1 / 30);
    expect(bik.audioStarted).toBe(true);
    expect(bik.audioStartTime).toBe(0);
    // The second packet is scheduled from the first one's start, not re-based.
    const second = bik.audio_nodes[1] as unknown as FakeSource;
    expect(second.started![0]).toBeCloseTo(1 / 30, 4);
    offline.currentTime = 0.5;
    bik.update(1 / 60);
    expect(bik.playbackPosition).toBeCloseTo(0.5);
  });

  it("moves queued sound to the capture context and keeps the picture's place", () => {
    const live = engine.audioCtx;
    const bik = playing(live);
    deliver(bik, 0, 0, 1);      // starts at 50, plays to 51
    deliver(bik, 1, 1, 1);      // queued for 51
    live.currentTime = 50.4;
    bik.update(0);
    expect(bik.playbackPosition).toBeCloseTo(0.4);

    const offline = new FakeContext(0);
    engine.audioCtx = offline;
    bus = movieBus(offline);
    for (const client of engine.contextClients) client.rebindContext();

    expect(bik.audioCtx).toBe(offline);
    const [now, next] = bik.audio_nodes as unknown as FakeSource[];
    expect(now.context).toBe(offline);
    expect(now.started![0]).toBe(0);
    expect(now.started![1]).toBeCloseTo(0.4);
    expect(next.started![0]).toBeCloseTo(0.6);
    expect(next.connectedTo).toBe(bus);
    bik.update(0);
    expect(bik.playbackPosition).toBeCloseTo(0.4);
    offline.currentTime = 0.25;
    bik.update(0);
    expect(bik.playbackPosition).toBeCloseTo(0.65);

    // A finished buffer lets go of itself on whichever context it ended on.
    next.onended!({ target: next } as unknown as Event);
    expect(bik.audio_nodes).toHaveLength(1);
  });

  it("leaves the client list when it stops", () => {
    const bik = playing(engine.audioCtx);
    bik.stop();
    expect(engine.contextClients.has(bik)).toBe(false);
  });

  it("asks the take to wait until a quarter second of frames is decoded", () => {
    const bik = playing(engine.audioCtx, 20);
    expect(bik.decodeBehind).toBe(true);
    for (let i = 0; i < 7; i++) (bik as any).handleWorkerMessage({ type: "frame", frameIndex: i, video: null, audio: null });
    expect(bik.decodeBehind).toBe(true);
    (bik as any).handleWorkerMessage({ type: "frame", frameIndex: 7, video: null, audio: null });
    expect(bik.decodeBehind).toBe(false);
    // Near the end it only needs the last frame.
    bik.playbackPosition = 19 / 30;
    for (let i = 8; i < 20; i++) (bik as any).handleWorkerMessage({ type: "frame", frameIndex: i, video: null, audio: null });
    expect(bik.decodeBehind).toBe(false);
    bik.isPlaying = false;
    bik.decodedThrough = -1;
    expect(bik.decodeBehind).toBe(false);
  });
});
