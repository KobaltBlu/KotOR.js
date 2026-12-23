import { describe, expect, it } from '@jest/globals';
import { WIPE_SOFTNESS, dipAmount, writeShotTransitionParams, type ShotTransitionState } from '@engine/render/gpu/GpuShotTransition';

describe('shot transition', () => {
  it('dips all the way half way, and shows none of its colour at either end', () => {
    expect([0, 0.25, 0.5, 0.75, 1].map(dipAmount)).toEqual([0, 0.5, 1, 0.5, 0]);
    expect([dipAmount(-1), dipAmount(2)]).toEqual([0, 0]);
  });

  it('writes the block its shader reads', () => {
    const out = new Float32Array(12);
    const state: ShotTransitionState = { kind: 'push', progress: 0.25, travel: [0, -1], color: [1, 0.5, 0] };
    writeShotTransitionParams(out, state);
    expect(out[0]).toBe(0.25);
    expect(out[1]).toBeCloseTo(WIPE_SOFTNESS);
    expect([...out.slice(4, 6)]).toEqual([0, -1]);
    expect([...out.slice(8)]).toEqual([1, 0.5, 0, 0.5]);
    writeShotTransitionParams(out, { ...state, progress: 3 });
    expect(out[0]).toBe(1);
  });
});
