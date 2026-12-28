import { describe, expect, it } from '@jest/globals';
import { PICTURE_BLUR_SIGMA, pictureFilterStages, writePictureFilterParams, type PictureFilterState } from '@engine/render/gpu/GpuPictureFilter';

const state = (values: Partial<PictureFilterState['values']> = {}): PictureFilterState => ({
  values: { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, colorize: 0, fade: 0, vignette: 0, grain: 0, blur: 0, sharpen: 0, scanlines: 0, fringe: 0, halation: 0, diffusion: 0, ...values },
  color: [1, 1, 1], time: 2, videoEffect: null, speedBlur: false, overbrighten: false, effectAmount: 0, luts: [],
});

describe('picture filter', () => {
  it('runs only the passes its sliders need', () => {
    expect(pictureFilterStages(null)).toEqual({ blur: false, grade: false });
    expect(pictureFilterStages(state())).toEqual({ blur: false, grade: false });
    expect(pictureFilterStages(state({ blur: 0.5 }))).toEqual({ blur: true, grade: false });
    // The lens and film effects are drawn on the scene, before tone mapping.
    expect(pictureFilterStages(state({ fringe: 1, halation: 1, diffusion: 1 }))).toEqual({ blur: false, grade: false });
    expect(pictureFilterStages(state({ saturation: -1 }))).toEqual({ blur: false, grade: true });
  });

  it('blurs by the picture\u2019s height and keeps the vignette inside the bars', () => {
    const at = (w: number, h: number, bars: number | null) => { const out = new Float32Array(24); writePictureFilterParams(out, state({ blur: 1 }), w, h, bars); return out; };
    expect(at(1920, 1080, null)[20]).toBeCloseTo(PICTURE_BLUR_SIGMA * 1080);
    expect(at(3840, 2160, null)[20]).toBeCloseTo(PICTURE_BLUR_SIGMA * 2160);
    expect([...at(1920, 1080, null).slice(18, 20)]).toEqual([1, 1]);
    expect(at(1920, 1080, 2.39)[19]).toBeCloseTo((16 / 9) / 2.39);
  });
});
