/**
 * @jest-environment node
 */
import { beforeEach, describe, expect, it } from '@jest/globals';
import { PRESENT_STAGES, PresentTimings } from '@engine/debug/PresentTimings';

const view = {
  sync: 0.3, objects: 0.5, animators: 0.05, lights: 0.15, grass: 0.1, textures: 0.05, gui: 0.03, ripples: 0.02,
  planar: 0.1, render: 2, probes: 0.05,
};
const render = { walk: 0.6, prepare: 0.45, upload: 0.1, encode: 0.25, submit: 0.02 };

describe('PresentTimings', () => {
  beforeEach(() => PresentTimings.reset());

  it('averages each stage over the frames since the last take', () => {
    PresentTimings.record(4, 0.8, 0.1, view, render);
    PresentTimings.record(6, 1.2, 0.1, view, render);
    const summary = PresentTimings.take();
    expect(summary.frames).toBe(2);
    expect(summary.avg).toBeCloseTo(5);
    expect(summary.max).toBe(6);
    expect(summary.stages.poses).toBeCloseTo(1);
    expect(summary.stages.walk).toBeCloseTo(0.6);
    expect(summary.stages.objects).toBeCloseTo(0.5);
  });

  it('puts the time no stage covers in other, so the stages add up to the total', () => {
    PresentTimings.record(5, 1, 0.1, view, render);
    const { stages, avg } = PresentTimings.take();
    const sum = PRESENT_STAGES.reduce((total, stage) => total + stages[stage], 0);
    expect(sum).toBeCloseTo(avg);
    expect(stages.other).toBeGreaterThan(0);
  });

  it('leaves the view and renderer stages out of a frame drawn without them', () => {
    PresentTimings.record(1, 0.2, 0.1, { ...view, render: 0 }, render);
    const { stages } = PresentTimings.take();
    expect(stages.walk).toBe(0);
    expect(stages.sync).toBe(0);
    expect(stages.other).toBeCloseTo(0.7);
  });

  it('starts again after a take', () => {
    PresentTimings.record(3, 1, 0, view, render);
    PresentTimings.take();
    expect(PresentTimings.take().frames).toBe(0);
  });
});
