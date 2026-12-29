/**
 * @jest-environment node
 *
 * Character generation previews idle on pause1/pause2, starting at a random
 * point on class selection; the main panel breaks into a random fidget every
 * ten to thirty seconds, letting the current loop finish first.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { AuroraAnimationFlag } from "@core/enums/animation/AuroraAnimationFlag";
import { CHARGEN_FIDGETS, chargenPauseCycle } from "@engine/module/creature/chargenPauseCycle";

/** rng returning the given fractions in turn. */
const seq = (...values: number[]) => {
  let i = 0;
  return () => values[i++ % values.length];
};

function preview(){
  const state = { elapsed: 0 };
  const manager = {
    currentAnimationState: state,
    addAnimationFlag: jest.fn(),
    playAnimation: jest.fn(),
    createAnimationState: () => ({ loop: false }),
  };
  const model = {
    animationManager: manager,
    playAnimation: jest.fn((name: string, _loop?: boolean, _speed?: number, _startAt?: number) => ({ name, length: 4 })),
    resolveAnimation: jest.fn((name: string) => ({ name, length: 2 })),
  };
  const creature: { model: any; animationDrivenByMenu?: boolean } = { model };
  return { creature, model, manager, state };
}

describe("chargenPauseCycle", () => {
  it("starts pause2 or pause1 looping at a random point", () => {
    const a = preview();
    // first interval, pause pick (odd → pause2), interval, phase 50%
    chargenPauseCycle(a.creature, 0, true, seq(0, 0.9, 0, 0.5));
    expect(a.model.playAnimation).toHaveBeenCalledWith("pause2", true, 1, 0.5);
    expect(a.creature.animationDrivenByMenu).toBe(true);

    const b = preview();
    chargenPauseCycle(b.creature, 0, true, seq(0, 0.1, 0, 0));
    expect(b.model.playAnimation).toHaveBeenCalledWith("pause1", true, 1, 0);
  });

  it("waits out the fidget interval (10 s at least)", () => {
    const p = preview();
    chargenPauseCycle(p.creature, 9.9, false, seq(0));
    expect(p.manager.playAnimation).not.toHaveBeenCalled();
  });

  it("finishes the current loop, then plays a fidget and returns to a pause", () => {
    const p = preview();
    // interval → 10 s; then pause pick (pause2), fidget index 3 (pausebrd)
    const rng = seq(0, 0.9, 3.5 / 6, 0);
    chargenPauseCycle(p.creature, 10, false, rng);

    expect(p.manager.addAnimationFlag).toHaveBeenCalledWith(AuroraAnimationFlag.FIRE_FORGET);
    const [fidget, pause] = p.manager.playAnimation.mock.calls as any[];
    expect(fidget[0].name).toBe(CHARGEN_FIDGETS[3]);
    expect(fidget[1]).toBe(AuroraAnimationFlag.QUEUE | AuroraAnimationFlag.FIRE_FORGET);
    expect(pause[0].name).toBe("pause2");
    expect(pause[1] & AuroraAnimationFlag.QUEUE).toBeTruthy();
    expect(pause[1] & AuroraAnimationFlag.LOOPING).toBeTruthy();
    expect(pause[2].loop).toBe(true);

    // The timer restarts.
    chargenPauseCycle(p.creature, 5, false, rng);
    expect(p.manager.playAnimation).toHaveBeenCalledTimes(2);
  });

  it("ignores a creature without a model", () => {
    expect(() => chargenPauseCycle({ model: undefined }, 1)).not.toThrow();
  });
});
