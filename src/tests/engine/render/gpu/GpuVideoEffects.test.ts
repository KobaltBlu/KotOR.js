import { describe, expect, it } from '@jest/globals';
import { OverlayCycle, allowedVideoEffect, splitVideoEffect, videoEffectStages } from '@engine/render/gpu/GpuVideoEffects';

const all = { noise: true, dream: true, fury: true };

describe('videoEffectStages', () => {
  it('runs nothing without an effect', () => {
    const stages = videoEffectStages(null, all);
    expect(stages.film || stages.dream || stages.fury).toBe(false);
  });

  it('film runs for saturation alone, noise only once its texture is loaded', () => {
    expect(videoEffectStages({ enableSaturation: true }, all)).toMatchObject({ film: true, grade: true, noise: false });
    expect(videoEffectStages({ enableScanNoise: true }, { ...all, noise: false }).film).toBe(false);
    expect(videoEffectStages({ enableScanNoise: true }, all)).toMatchObject({ film: true, noise: true, grade: false });
  });

  it('clairvoyance and full clairvoyance draw the same overlay, once its pattern is loaded', () => {
    expect(videoEffectStages({ enableClairVoyance: true }, all)).toEqual(videoEffectStages({ enableClairVoyanceFull: true }, all));
    expect(videoEffectStages({ enableClairVoyanceFull: true }, all).dream).toBe(true);
    expect(videoEffectStages({ enableClairVoyance: true }, { ...all, dream: false }).dream).toBe(false);
  });

  it('fury needs its overlay texture', () => {
    expect(videoEffectStages({ enableFury: true }, all).fury).toBe(true);
    expect(videoEffectStages({ enableFury: true }, { ...all, fury: false }).fury).toBe(false);
  });
});

describe('allowedVideoEffect', () => {
  const all = { filmGrain: true, colorTint: true, visionWarp: true, furyOverlay: true };
  const effect = { enableScanNoise: true, enableSaturation: true, enableClairVoyance: true, enableFury: true, saturation: 0.5 };

  it('keeps the effect as it is while every stage is allowed', () => {
    expect(allowedVideoEffect(effect, all)).toBe(effect);
  });

  it('drops only the stages switched off, keeping the rest of the effect', () => {
    const grainless = allowedVideoEffect(effect, { ...all, filmGrain: false });
    expect(grainless.enableScanNoise).toBe(false);
    expect(grainless.enableSaturation).toBe(true);
    expect(grainless.saturation).toBe(0.5);
    const stages = videoEffectStages(allowedVideoEffect(effect, { filmGrain: false, colorTint: false, visionWarp: false, furyOverlay: false }), { noise: true, dream: true, fury: true });
    expect(stages).toEqual({ film: false, noise: false, grade: false, dream: false, fury: false });
    expect(effect.enableScanNoise).toBe(true);
  });
});

describe('splitVideoEffect', () => {
  it('leaves the tint for after the lens flares', () => {
    const effect = { enableScanNoise: true, enableSaturation: true, saturation: 0.2, modulation: { red: 1, green: 0.5, blue: 0.5 } };
    const { picture, grade } = splitVideoEffect(effect);
    expect(videoEffectStages(picture, all)).toMatchObject({ film: true, noise: true, grade: false });
    expect(videoEffectStages(grade, all)).toMatchObject({ film: true, noise: false, grade: true });
    expect(grade).toMatchObject({ saturation: 0.2, modulation: effect.modulation });
    expect(splitVideoEffect({ enableScanNoise: true }).grade).toBeNull();
    expect(splitVideoEffect(null)).toEqual({ picture: null, grade: null });
  });
});

describe('OverlayCycle', () => {
  it('moves on once 1/fps has gone by, counts again from zero, and wraps round', () => {
    const cycle = new OverlayCycle();
    cycle.advance(0.25, 4, 3);
    expect(cycle.index).toBe(0);
    cycle.advance(0.125, 4, 3);
    expect(cycle.index).toBe(1);
    // Nothing of the last step is carried over, and a long frame is one picture.
    cycle.advance(0.25, 4, 3);
    expect(cycle.index).toBe(1);
    cycle.advance(5, 4, 3);
    expect(cycle.index).toBe(2);
    cycle.advance(5, 4, 3);
    expect(cycle.index).toBe(0);
  });

  it('stands still while the game does, and starts over when asked', () => {
    const cycle = new OverlayCycle();
    cycle.advance(1, 16, 16);
    cycle.advance(0, 16, 16);
    expect(cycle.index).toBe(1);
    cycle.restart();
    expect(cycle.index).toBe(0);
  });
});
