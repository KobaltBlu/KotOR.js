/**
 * @jest-environment node
 *
 * A creature's model stops posing (clips still advance) when it was not drawn
 * last frame, unless it is in the party, in a cutscene or dialog, or TSL's
 * forceAlwaysUpdate is set; far creatures pose at a lower rate.
 */
import { describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/runtime/ModuleLoadCoordinator", () => ({
  ModuleLoadCoordinator: { LoadModuleWithAreaTransitionFade: jest.fn() },
}));
jest.mock("@core/filesystem/ConfigClient", () => ({
  ConfigClient: { get: jest.fn(() => false) },
}));

import "@engine/module/Trigger";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { CreatureAnimationService } from "@engine/module/creature/CreatureAnimationService";
import { setDefaultRuntimeContext } from "@engine/runtime/context/defaultRuntimeContext";
import { createTestRuntimeContext } from "@engine/runtime/context/createTestRuntimeContext";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { LIPObject } from "@core/resource/LIPObject";

type Opts = { lip?: LIPObject; visible?: boolean; inParty?: boolean; cutscene?: boolean; dialog?: boolean; forceAlwaysUpdate?: boolean; distance?: number; oddFrame?: boolean; fog?: { near: number; far: number } };

function playback(opts: Opts){
  const model = Object.assign(Object.create(GpuOdysseyModel.prototype), {
    bonesInitialized: true, visible: opts.visible ?? true, oddFrame: opts.oddFrame ?? false,
    animateFrame: true, update: jest.fn(),
  }) as GpuOdysseyModel & { update: jest.Mock };
  Object.defineProperty(model, "hturn_g", { value: undefined });
  const host: any = {
    model, forceAlwaysUpdate: !!opts.forceAlwaysUpdate, cutsceneMode: !!opts.cutscene,
    distanceToCamera: opts.distance ?? 5,
    area: opts.fog ? { renderSettings: { fog: { enabled: true, ...opts.fog } } } : undefined,
    animationState: { index: -1 }, animSpeed: 1, movementSpeed: 1, lipObject: opts.lip,
    updateHeadTracking: jest.fn(),
  };
  setDefaultRuntimeContext(createTestRuntimeContext({
    getParty: () => (opts.inParty ? [host] : []),
    getMode: () => (opts.dialog ? EngineMode.DIALOG : EngineMode.INGAME),
  } as any));
  let lipDuringUpdate: unknown = "unset";
  model.update.mockImplementation(() => { lipDuringUpdate = model.lip; });
  new CreatureAnimationService(host).updateModelPlayback(0.016);
  return Object.assign(model, { host, lipDuringUpdate });
}

describe("CreatureAnimationService animateFrame gate", () => {
  it("stops posing a creature that was not drawn, but still advances its clips", () => {
    const model = playback({ visible: false });
    expect(model.animateFrame).toBe(false);
    expect(model.update).toHaveBeenCalledWith(0.016);
  });

  it.each([
    ["in the party", { inParty: true }],
    ["in a cutscene", { cutscene: true }],
    ["in dialog", { dialog: true }],
    ["with forceAlwaysUpdate", { forceAlwaysUpdate: true }],
  ] as const)("keeps posing a hidden creature %s", (_, opts) => {
    expect(playback({ visible: false, ...opts }).animateFrame).toBe(true);
  });

  it("poses creatures past 50m at 30 a second, on whichever tick", () => {
    for (const oddFrame of [false, true]) {
      const far = playback({ distance: 60, oddFrame });
      expect(far.animateFrame).toBe(true);
      expect(far.poseInterval).toBeCloseTo(1 / 30);
    }
    expect(playback({ distance: 40 }).poseInterval).toBe(0);
  });

  it("poses a creature in the fog's near band at the distant rate", () => {
    const fog = { near: 20, far: 40 };
    expect(playback({ distance: 10, fog }).poseInterval).toBe(0);
    expect(playback({ distance: 30, fog }).poseInterval).toBeCloseTo(1 / 30);
    expect(playback({ distance: 45, fog }).animateFrame).toBe(false);
  });

  it("follows the distant pose settings", () => {
    const distance = CreatureAnimationService.distantPoseDistance, rate = CreatureAnimationService.distantPoseRate;
    try {
      CreatureAnimationService.distantPoseDistance = 20;
      CreatureAnimationService.distantPoseRate = 20;
      expect(playback({ distance: 25 }).poseInterval).toBeCloseTo(1 / 20);
    } finally {
      CreatureAnimationService.distantPoseDistance = distance;
      CreatureAnimationService.distantPoseRate = rate;
    }
  });

  it("does not hold back the pose of a creature it stops posing", () => {
    expect(playback({ visible: false, distance: 60 }).poseInterval).toBe(0);
  });

  it("hands the creature's LIP to its model before posing and advances the clock", () => {
    const lip = new LIPObject(null as unknown as Uint8Array);
    lip.duration = 1;
    lip.keyframes = [{ uuid: "a", time: 0, shape: 0 }];
    const model = playback({ lip, dialog: true });
    expect(model.lipDuringUpdate).toBe(lip);
    expect(lip.elapsed).toBeCloseTo(0.016);
    expect(playback({}).lip).toBeNull();
  });
});
