/**
 * @jest-environment node
 *
 * Frame-stepped take audio: the WAV writer, the audio clock, render-block
 * timing and moving a playing source between audio contexts.
 */
import { describe, expect, test, afterEach, jest } from '@jest/globals';
import { encodeWav } from '@engine/machinima/wav';
import { suspendBlock } from '@engine/machinima/MachinimaAudioCapture';
import { AudioClock } from '@engine/audio/AudioClock';
import { bufferPosition, moveSource, startSource, stopSourceAt } from '@engine/audio/audioSourceTiming';

describe('encodeWav', () => {
  test('writes a 16-bit PCM header and interleaves channels', () => {
    const left = new Float32Array([0, 1, -1, 0.5]);
    const right = new Float32Array([0, -1, 1, -0.5]);
    const bytes = encodeWav([left, right], 48000, 3);
    const view = new DataView(bytes.buffer);
    const text = (o: number, n: number) => String.fromCharCode(...bytes.slice(o, o + n));
    expect(text(0, 4)).toBe('RIFF');
    expect(text(8, 4)).toBe('WAVE');
    expect(view.getUint16(20, true)).toBe(1);
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint32(28, true)).toBe(48000 * 4);
    expect(view.getUint16(34, true)).toBe(16);
    expect(view.getUint32(40, true)).toBe(3 * 2 * 2);
    expect(bytes.length).toBe(44 + 12);
    // Frame 1: left full scale, right negative full scale.
    expect(view.getInt16(44 + 4, true)).toBe(0x7fff);
    expect(view.getInt16(44 + 6, true)).toBe(-0x8000);
    expect(view.getInt16(44 + 8, true)).toBe(-0x8000);
    expect(view.getInt16(44 + 10, true)).toBe(0x7fff);
  });

  test('clamps out-of-range samples and pads short channels with silence', () => {
    const bytes = encodeWav([new Float32Array([2, -3])], 44100, 4);
    const view = new DataView(bytes.buffer);
    expect(view.getInt16(44, true)).toBe(0x7fff);
    expect(view.getInt16(46, true)).toBe(-0x8000);
    expect(view.getInt16(48, true)).toBe(0);
    expect(view.getInt16(50, true)).toBe(0);
  });
});

describe('encodeWav float32', () => {
  test('writes IEEE float with a fact chunk and keeps peaks above full scale', () => {
    const bytes = encodeWav([new Float32Array([0.5, 1.75]), new Float32Array([-2.5, 0])], 48000, 2, 'float32');
    const view = new DataView(bytes.buffer);
    const text = (o: number, n: number) => String.fromCharCode(...bytes.slice(o, o + n));
    expect(text(12, 4)).toBe('fmt ');
    expect(view.getUint32(16, true)).toBe(18);
    expect(view.getUint16(20, true)).toBe(3);
    expect(view.getUint16(34, true)).toBe(32);
    expect(view.getUint32(28, true)).toBe(48000 * 8);
    expect(text(38, 4)).toBe('fact');
    expect(view.getUint32(46, true)).toBe(2);
    expect(text(50, 4)).toBe('data');
    expect(view.getUint32(54, true)).toBe(16);
    expect(view.getUint32(4, true)).toBe(bytes.length - 8);
    expect(view.getFloat32(58, true)).toBeCloseTo(0.5);
    expect(view.getFloat32(62, true)).toBeCloseTo(-2.5);
    expect(view.getFloat32(66, true)).toBeCloseTo(1.75);
    expect(bytes.length).toBe(58 + 16);
  });
});

describe('suspendBlock', () => {
  test('frame 30 at 60 fps lands on sample 24064, as Chrome renders it', () => {
    expect(suspendBlock(30 / 60, 48000) * 128).toBe(24064);
  });

  test('each 60 fps frame lands in a later 128-sample block at 48 kHz', () => {
    let previous = -1;
    for (let frame = 1; frame <= 600; frame++) {
      const block = suspendBlock(frame / 60, 48000);
      expect(block).toBeGreaterThan(previous);
      // On or up to one block (2.7 ms) after the frame's exact time.
      const late = (block * 128) / 48000 - frame / 60;
      expect(late).toBeGreaterThanOrEqual(-1e-9);
      expect(late).toBeLessThan(128 / 48000);
      previous = block;
    }
  });
});

describe('AudioClock', () => {
  afterEach(() => {
    AudioClock.release();
    jest.useRealTimers();
  });

  test('follows an audio context and never goes back when released', () => {
    let audioSeconds = 0;
    const before = AudioClock.nowMs();
    AudioClock.follow(() => audioSeconds);
    expect(AudioClock.driven).toBe(true);
    expect(AudioClock.nowMs()).toBeCloseTo(before, -1);
    audioSeconds = 2;
    const during = AudioClock.nowMs();
    expect(during - before).toBeGreaterThanOrEqual(1999);
    AudioClock.release();
    expect(AudioClock.driven).toBe(false);
    expect(AudioClock.nowMs()).toBeGreaterThanOrEqual(during);
  });

  test('timers wait in audio time while driven', () => {
    let audioSeconds = 0;
    AudioClock.follow(() => audioSeconds);
    const fired: string[] = [];
    AudioClock.setTimeout(() => fired.push('fade'), 800);
    audioSeconds = 0.5;
    AudioClock.runDue();
    expect(fired).toEqual([]);
    audioSeconds = 0.81;
    AudioClock.runDue();
    expect(fired).toEqual(['fade']);
  });

  test('timers still waiting at release run after what is left of their delay', () => {
    jest.useFakeTimers();
    let audioSeconds = 0;
    AudioClock.follow(() => audioSeconds);
    const fired: string[] = [];
    AudioClock.setTimeout(() => fired.push('stop'), 1000);
    audioSeconds = 0.4;
    AudioClock.release();
    jest.advanceTimersByTime(550);
    expect(fired).toEqual([]);
    jest.advanceTimersByTime(100);
    expect(fired).toEqual(['stop']);
  });
});

describe('bufferPosition', () => {
  test('one-shots run on past the end; loops wrap inside the loop', () => {
    expect(bufferPosition({ offset: 0 }, 1.5, 1, 2, false)).toBeCloseTo(1.5);
    expect(bufferPosition({ offset: 0 }, 3, 1, 2, false)).toBeCloseTo(3);
    expect(bufferPosition({ offset: 0 }, 5, 1, 2, true)).toBeCloseTo(1);
    expect(bufferPosition({ offset: 0.5 }, 1, 2, 2, true)).toBeCloseTo(0.5);
    expect(bufferPosition({ offset: 0 }, 3.25, 1, 4, true, 1, 3)).toBeCloseTo(1.25);
    expect(bufferPosition({ offset: 0 }, -1, 1, 2, false)).toBe(0);
  });
});

// --- a minimal fake of the Web Audio pieces moveSource touches ------------------

class FakeParam { value = 1; }
class FakeSource {
  buffer: { duration: number } | null = null;
  loop = false; loopStart = 0; loopEnd = 0;
  playbackRate = new FakeParam(); detune = new FakeParam();
  onended: ((e: Event) => void) | null = null;
  started: [number, number] | null = null;
  stopped: number | null = null;
  connectedTo: unknown = null;
  disconnected = false;
  constructor(public context: FakeContext) {}
  start(when = 0, offset = 0) { this.started = [when, offset]; }
  stop(when = 0) { this.stopped = when; }
  connect(node: unknown) { this.connectedTo = node; }
  disconnect() { this.disconnected = true; }
}
class FakeContext {
  constructor(public currentTime: number) {}
  createBufferSource() { return new FakeSource(this); }
}

describe('moveSource', () => {
  const asSource = (s: FakeSource) => s as unknown as AudioBufferSourceNode;

  test('a one-shot carries on from the same point on the new context', () => {
    const live = new FakeContext(99);
    const offline = new FakeContext(0);
    const old = new FakeSource(live);
    old.buffer = { duration: 3 };
    (old as any).name = 'cb_sh_blast';
    (old as any).__priorityVoiceId = 7;
    const onended = () => {};
    old.onended = onended;
    startSource(asSource(old), 99);
    live.currentTime = 100;
    const destination = { context: offline };
    const copy = moveSource(asSource(old), destination as unknown as AudioNode) as unknown as FakeSource;
    expect(copy.context).toBe(offline);
    expect(copy.connectedTo).toBe(destination);
    expect(copy.started![0]).toBe(0);
    expect(copy.started![1]).toBeCloseTo(1);
    expect(copy.onended).toBe(onended);
    expect((copy as any).name).toBe('cb_sh_blast');
    expect((copy as any).__priorityVoiceId).toBe(7);
    expect(old.onended).toBeNull();
    expect(old.disconnected).toBe(true);
  });

  test('a delayed start keeps its delay, and a scheduled stop keeps its distance', () => {
    const live = new FakeContext(10);
    const offline = new FakeContext(5);
    const old = new FakeSource(live);
    old.buffer = { duration: 4 };
    live.currentTime = 9;
    startSource(asSource(old), 10.5);
    stopSourceAt(asSource(old), 12);
    live.currentTime = 10;
    const copy = moveSource(asSource(old), { context: offline } as unknown as AudioNode) as unknown as FakeSource;
    expect(copy.started![0]).toBeCloseTo(5.5);
    expect(copy.started![1]).toBe(0);
    expect(copy.stopped).toBeCloseTo(7);
  });

  test('a looping track wraps, and a finished one-shot still ends on the new context', () => {
    const live = new FakeContext(0);
    const offline = new FakeContext(2);
    const loop = new FakeSource(live);
    loop.buffer = { duration: 10 };
    loop.loop = true;
    startSource(asSource(loop), 0);
    live.currentTime = 25;
    const moved = moveSource(asSource(loop), { context: offline } as unknown as AudioNode) as unknown as FakeSource;
    expect(moved.started![1]).toBeCloseTo(5);
    expect(moved.stopped).toBeNull();

    const done = new FakeSource(live);
    done.buffer = { duration: 1 };
    live.currentTime = 28;
    startSource(asSource(done), 28);
    live.currentTime = 30;
    const ended = moveSource(asSource(done), { context: offline } as unknown as AudioNode) as unknown as FakeSource;
    expect(ended.started).toEqual([2, 1]);
    expect(ended.stopped).toBe(2);
  });
});
