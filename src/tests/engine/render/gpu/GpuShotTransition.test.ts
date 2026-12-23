import { describe, expect, it } from '@jest/globals';
import { dipAmount, writeShotTransitionParams, type ShotTransitionState } from '@engine/render/gpu/GpuShotTransition';

describe('shot transition', () => {
  it('dips all the way half way, and shows none of its colour at either end', () => {
    expect([0, 0.25, 0.5, 0.75, 1].map(dipAmount)).toEqual([0, 0.5, 1, 0.5, 0]);
    expect([dipAmount(-1), dipAmount(2)]).toEqual([0, 0]);
  });

  it('writes the block its shader reads', () => {
    const out = new Float32Array(12);
    const state: ShotTransitionState = { kind: 'push', progress: 0.25, travel: [0, -1], color: [1, 0.5, 0], reverse: true, softness: 0.3, alone: false };
    writeShotTransitionParams(out, state, 1000);
    expect(out[0]).toBe(0.25);
    expect(out[1]).toBeCloseTo(0.3);
    expect(out[3]).toBe(1);
    expect([...out.slice(4, 6)]).toEqual([0, -1]);
    expect([...out.slice(8)]).toEqual([1, 0.5, 0, 0.5]);
    writeShotTransitionParams(out, { ...state, progress: 3 }, 1000);
    expect(out[0]).toBe(1);
  });

  it('is sharp at both ends of a blur, and changes shots where it is strongest', () => {
    const out = new Float32Array(12);
    const at = (progress: number, alone: boolean) => {
      writeShotTransitionParams(out, { kind: 'blur', progress, travel: [1, 0], color: [0, 0, 0], reverse: false, softness: 0, alone }, 1000);
      return { shown: out[0], sigma: out[2] };
    };
    expect([at(0, false), at(1, false)]).toEqual([{ shown: 0, sigma: 0 }, { shown: 1, sigma: 0 }]);
    expect(at(0.5, false).shown).toBe(0.5);
    expect(at(0.5, false).sigma).toBeGreaterThan(at(0.3, false).sigma);
    // With one shot drawn there is no other to mix in.
    expect(at(0.2, true).shown).toBe(1);
  });
});
