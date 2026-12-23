import { describe, expect, it } from '@jest/globals';
import { FILM_GRAIN_DEVIATION, FILM_GRAIN_SIZE, writeFilmGrainParams } from '@engine/render/gpu/GpuFilmGrain';

const params = (strength: number, time: number, height = 1080) => {
  const out = new Float32Array(8);
  writeFilmGrainParams(out, strength, time, height);
  return [...out];
};

describe('film grain', () => {
  it('holds each pattern for a 24th of a second, whatever the frame rate, then moves it', () => {
    const first = params(1, 10.001);
    expect(params(1, 10.04)).toEqual(first);
    const next = params(1, 10.043);
    expect(next[6]).toBe(first[6] + 1);
    expect(next.slice(0, 4)).not.toEqual(first.slice(0, 4));
  });

  it('turns the pattern without stretching it, even after hours of play', () => {
    for (const time of [0, 3.3, 100000]) {
      const [, , cos, sin] = params(1, time);
      expect(cos * cos + sin * sin).toBeCloseTo(1, 5);
    }
  });

  it('grows with the picture, never under a pixel, and follows the strength', () => {
    expect(params(1, 0, 2160)[4]).toBeCloseTo(FILM_GRAIN_SIZE * 2160);
    expect(params(1, 0, 480)[4]).toBe(1);
    expect(params(2, 0)[5]).toBeCloseTo(FILM_GRAIN_DEVIATION * 2);
    expect(params(0, 0)[5]).toBe(0);
  });
});
