/**
 * @jest-environment node
 *
 * Holding a movie: pause keeps the sound that was queued and picks it up where
 * it stopped, and a seek decodes up to the frame, keeping only the sound
 * still to be heard.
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
  createGain() { return { context: this, gain: new FakeParam(), connect() { /* noop */ }, disconnect() { /* noop */ } }; }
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

const sources = (bik: BIKObject) => bik.audio_nodes as unknown as FakeSource[];

describe("BIKObject held", () => {
  let ctx: FakeContext;
  beforeEach(() => {
    ctx = engine.audioCtx = new FakeContext(50);
    engine.contextClients.clear();
    bus = movieBus(ctx);
  });

  it("pauses and plays on from the same place", () => {
    const bik = playing(ctx);
    deliver(bik, 0, 0, 1);
    deliver(bik, 1, 1, 1);
    const first = sources(bik)[0];
    ctx.currentTime = 50.4;
    bik.pause();
    expect(first.stopped).toBe(0);
    expect(bik.audio_nodes).toHaveLength(0);

    ctx.currentTime = 60;
    bik.update(1);
    expect(bik.playbackPosition).toBeCloseTo(0.4);
    // Sound the decoder sends meanwhile waits too.
    deliver(bik, 2, 2, 1);
    expect(bik.audio_nodes).toHaveLength(0);

    bik.resume();
    expect(sources(bik).map((node) => node.started!.map((n) => Number(n.toFixed(3))))).toEqual([[60, 0.4], [60.6, 0], [61.6, 0]]);
    ctx.currentTime = 60.5;
    bik.update(0);
    expect(bik.playbackPosition).toBeCloseTo(0.9);
  });

  it("goes back to a time by decoding from the start, and drops what was asked for before", () => {
    const bik = playing(ctx, 300);
    const sent: any[] = [];
    bik.worker = { postMessage: (message: unknown) => sent.push(message), terminate() { /* noop */ } } as unknown as Worker;
    bik.nextFrameToRequest = 200;
    deliver(bik, 0, 0, 1);

    bik.seek(3);
    expect(bik.seeking).toBe(true);
    expect(bik.playbackPosition).toBeCloseTo(3);
    expect(sent[0]).toEqual({ type: "rewind" });
    const reply = (frameIndex: number, extra: object = {}) => (bik as any).handleWorkerMessage({ type: "frame", frameIndex, video: null, audio: null, turn: 1, ...extra });
    // One asked for before the seek is not taken for one of its own.
    reply(90, { turn: 0 });
    expect(bik.seeking).toBe(true);

    const yuv = { width: 1, height: 1 };
    const sampleRate = 22050;
    const sound = (at: number) => ({ pcm: [new ArrayBuffer(4)], channels: 1, sampleRate, sampleCount: sampleRate, ptsSamples: at * sampleRate });
    for (let i = 0; i < 90; i++) {
      reply(i, i === 40 ? { audio: sound(1) } : i === 80 ? { audio: sound(2.5) } : {});
      bik.update(0);
    }
    const asked = sent.filter((message) => message.type === "decode");
    expect(asked.map((message) => message.frameIndex)).toEqual([...Array(91).keys()]);
    expect([asked[0], asked[60], asked[90]].map((message) => message.outputFormat)).toEqual(["none", "audio", "yuv"]);

    ctx.currentTime = 70;
    reply(90, { video: { yuv } });
    expect(bik.seeking).toBe(false);
    expect(bik.getCurrentFrame()).toBe(yuv);
    // The sound from 2.5 s plays from its middle; the one that ended before 3 s doesn't.
    expect(sources(bik).map((node) => node.started)).toEqual([[70, 0.5]]);
    ctx.currentTime = 70.5;
    bik.update(0);
    expect(bik.playbackPosition).toBeCloseTo(3.5);
  });

  it("stays paused where a paused movie is moved to, and plays from there", () => {
    const bik = playing(ctx, 300);
    bik.worker = { postMessage() { /* noop */ }, terminate() { /* noop */ } } as unknown as Worker;
    bik.pause();
    bik.seek(1);
    (bik as any).handleWorkerMessage({ type: "frame", frameIndex: 30, video: null, audio: null, turn: 1 });
    ctx.currentTime = 80;
    bik.update(1);
    expect(bik.playbackPosition).toBeCloseTo(1);
    bik.resume();
    ctx.currentTime = 81;
    bik.update(0);
    expect(bik.playbackPosition).toBeCloseTo(2);
  });

  it("sends its sound through its own volume only once one is set", () => {
    const bik = playing(ctx);
    deliver(bik, 0, 0, 1);
    expect(sources(bik)[0].connectedTo).toBe(bus);
    bik.setVolume(0.5);
    expect((sources(bik)[0].connectedTo as any).gain.value).toBe(0.5);
  });

  it("makes no sound when shown silent, whatever its volume", () => {
    const bik = playing(ctx);
    bik.silent = true;
    deliver(bik, 0, 0, 1);
    expect((sources(bik)[0].connectedTo as any).gain.value).toBe(0);
    bik.setVolume(0.5);
    expect((sources(bik)[0].connectedTo as any).gain.value).toBe(0);
  });
});
