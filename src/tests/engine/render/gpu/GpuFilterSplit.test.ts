import { describe, expect, it, jest } from '@jest/globals';
import { GpuFilterSplit, splitColumns } from '@engine/render/gpu/GpuFilterSplit';
import { lutTexels, pictureFilterStages, writePictureFilterParams, type PictureFilterState } from '@engine/render/gpu/GpuPictureFilter';
import { toHalf } from '@engine/render/gpu/GpuPlaceableLightmaps';

describe('filter split', () => {
  it('leaves whole columns, and none without a split', () => {
    expect([splitColumns(null, 100), splitColumns(0, 100), splitColumns(0.255, 100), splitColumns(1, 100), splitColumns(4, 100)]).toEqual([0, 0, 26, 100, 100]);
  });

  it('puts the left of the picture back after the effect has run', () => {
    const steps: string[] = [];
    const device = { createTexture: () => ({ format: 'rgba8unorm', destroy: jest.fn(), createView: () => ({}) }) } as unknown as GPUDevice;
    const effect = { stage: 'final' as const, enabled: true, encode: () => { steps.push('effect'); } };
    const encoder = { copyTextureToTexture: (_from: unknown, _to: unknown, size: number[]) => { steps.push(`copy ${size.join('x')}`); } } as unknown as GPUCommandEncoder;
    const target = { color: { width: 200, height: 100, handle: {} }, format: 'rgba8unorm', generation: 0 } as any;
    const split = new GpuFilterSplit(device, effect);
    expect([split.stage, split.enabled]).toEqual(['final', true]);
    split.encode(encoder, target);
    expect(steps).toEqual(['effect']);
    split.split = 0.25;
    split.encode(encoder, target);
    expect(steps.slice(1)).toEqual(['copy 50x100', 'effect', 'copy 50x100']);
  });
});

describe('colour tables', () => {
  const values = { exposure: 0, contrast: 0, saturation: 0, temperature: 0, tint: 0, colorize: 0, fade: 0, vignette: 0, grain: 0, blur: 0, sharpen: 0, scanlines: 0, fringe: 0 };
  const lut = { size: 2, data: Float32Array.from({ length: 24 }, (_, i) => i / 24) };

  it('run the grade by themselves, each with its own amount', () => {
    const state: PictureFilterState = { values, color: [1, 1, 1], time: 0, videoEffect: null, speedBlur: false, overbrighten: false, effectAmount: 0, luts: [{ lut, amount: 0.75 }, { lut, amount: 0.25 }] };
    expect(pictureFilterStages(state)).toEqual({ blur: false, grade: true });
    const out = new Float32Array(24);
    writePictureFilterParams(out, state, 100, 100, null);
    expect([...out.slice(20)]).toEqual([0, 0.75, 0.25, 0]);
  });

  it('are sent as four halves a colour', () => {
    const texels = lutTexels(lut);
    expect(texels).toHaveLength(32);
    expect([...texels.slice(4, 8)]).toEqual([3 / 24, 4 / 24, 5 / 24, 1].map(toHalf));
  });
});
