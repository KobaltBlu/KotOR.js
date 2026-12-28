/**
 * A sound held while a menu is open plays on from where it was.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { holdSource, pauseSource, releaseSource, resumeSource, startSource } from '@engine/audio/audioSourceTiming';

function context(){
  const ctx: any = { currentTime: 0, made: [] };
  ctx.createBufferSource = () => {
    const source: any = {
      context: ctx, playbackRate: { value: 1 }, loop: false, starts: [], stopped: false,
      start(...args: number[]){ this.starts.push(args); }, stop(){ this.stopped = true; }, connect(to: any){ this.to = to; }, disconnect(){ this.to = undefined; },
    };
    ctx.made.push(source);
    return source;
  };
  return ctx;
}

describe('pausing a sound', () => {
  it('stops it without ending it, and resumes at the same point', () => {
    const ctx = context();
    const source = ctx.createBufferSource();
    source.buffer = { duration: 8 };
    source.name = 'n_vo';
    source.onended = () => { throw new Error('ended'); };
    ctx.currentTime = 2;
    startSource(source, 2);
    ctx.currentTime = 5;
    const offset = pauseSource(source);
    expect(offset).toBe(3);
    expect(source.stopped).toBe(true);
    expect(source.onended).toBeNull();

    ctx.currentTime = 60;
    const node: any = { context: ctx };
    const copy: any = resumeSource(source, offset, node);
    expect(copy.starts).toEqual([[60, 3]]);
    expect(copy.name).toBe('n_vo');
    expect(copy.to).toBe(node);
    ctx.currentTime = 61;
    expect(pauseSource(copy)).toBe(4);
  });

  it('holds a sound at its place and lets the same source play on', () => {
    const ctx = context();
    const source = ctx.createBufferSource();
    const out: any = { context: ctx };
    source.buffer = { duration: 8 };
    source.playbackRate.value = 1.2;
    source.connect(out);
    startSource(source, 0);
    ctx.currentTime = 2;
    holdSource(source);
    holdSource(source);
    expect([source.playbackRate.value, source.to]).toEqual([0, undefined]);
    expect(source.stopped).toBe(false);

    ctx.currentTime = 90;
    releaseSource(source, out);
    expect([source.playbackRate.value, source.to]).toEqual([1.2, out]);
    ctx.currentTime = 91;
    expect(pauseSource(source)).toBeCloseTo(3.6);
  });
});
