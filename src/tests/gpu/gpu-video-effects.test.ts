import { describe, expect, it } from '@jest/globals';
import { videoEffectStages } from '@engine/render/gpu/GpuVideoEffects';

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
