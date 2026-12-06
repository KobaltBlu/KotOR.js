/**
 * Letting go of the left stick stops the player: both movement axes are
 * cleared, not only forward (which is all the movement keys reset).
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { applyStickAxes, createPlayerCamRelativeState, setPlayerAxes } from '@engine/controls/player-cam-relative-control';

describe('left stick axes', () => {
  it('sets forward from up and right from right while pushed', () => {
    const state = createPlayerCamRelativeState();
    expect(applyStickAxes(state, 0.7, -0.5, false, false)).toBe(true);
    expect(state.axisForward).toBeCloseTo(0.5);
    expect(state.axisRight).toBeCloseTo(0.7);
    expect(state.active).toBe(true);
  });

  it('clears both axes on release, even after the keys have reset forward', () => {
    const state = createPlayerCamRelativeState();
    const held = applyStickAxes(state, 0.7, -0.5, false, false);
    // The movement keys run each frame and reset forward, keeping the sideways axis.
    setPlayerAxes(state, 0, state.axisRight, false);
    expect(state.axisRight).toBeCloseTo(0.7);
    expect(applyStickAxes(state, 0, 0, false, held)).toBe(false);
    expect(state.axisForward).toBe(0);
    expect(state.axisRight).toBe(0);
    expect(state.active).toBe(false);
  });

  it('leaves the axes to the keys when the stick was already idle', () => {
    const state = createPlayerCamRelativeState();
    setPlayerAxes(state, 1, 0, false); // W held
    expect(applyStickAxes(state, 0, 0, false, false)).toBe(false);
    expect(state.axisForward).toBe(1);
  });
});
