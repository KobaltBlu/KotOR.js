import { describe, expect, it } from '@jest/globals';
import { allowedVideoEffect, videoEffectStages } from '@engine/render/gpu/GpuVideoEffects';

const all = { noise: true, fury: true, distortion: true };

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

  it('full clairvoyance implies the dream warp', () => {
    expect(videoEffectStages({ enableClairVoyanceFull: true }, all)).toMatchObject({ dream: true, dreamFull: true });
    expect(videoEffectStages({ enableClairVoyance: true }, { ...all, distortion: false }).dream).toBe(false);
    // Force Sight's desaturated scene skips the warp.
    expect(videoEffectStages({ enableClairVoyance: true }, { ...all, desaturated: true }).dream).toBe(false);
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
    const stages = videoEffectStages(allowedVideoEffect(effect, { filmGrain: false, colorTint: false, visionWarp: false, furyOverlay: false }), { noise: true, fury: true, distortion: true });
    expect(stages).toEqual({ film: false, noise: false, grade: false, dream: false, dreamFull: false, fury: false });
    expect(effect.enableScanNoise).toBe(true);
  });
});
