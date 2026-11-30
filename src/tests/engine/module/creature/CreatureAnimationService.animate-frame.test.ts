/**
 * @jest-environment node
 *
 * A creature's model stops posing (clips still advance) when it was not drawn
 * last frame, unless it is in the party, in a cutscene or dialog, or TSL's
 * forceAlwaysUpdate is set; far creatures pose every other frame.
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

type Opts = { lip?: LIPObject; visible?: boolean; inParty?: boolean; cutscene?: boolean; dialog?: boolean; forceAlwaysUpdate?: boolean; distance?: number; oddFrame?: boolean };

function playback(opts: Opts){
  const model = Object.assign(Object.create(GpuOdysseyModel.prototype), {
    bonesInitialized: true, visible: opts.visible ?? true, oddFrame: opts.oddFrame ?? false,
    animateFrame: true, update: jest.fn(),
  }) as GpuOdysseyModel & { update: jest.Mock };
  Object.defineProperty(model, "hturn_g", { value: undefined });
  const host: any = {
    model, forceAlwaysUpdate: !!opts.forceAlwaysUpdate, cutsceneMode: !!opts.cutscene,
    distanceToCamera: opts.distance ?? 5, area: undefined,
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

  it("poses creatures past 50m on odd frames only", () => {
    expect(playback({ distance: 60, oddFrame: false }).animateFrame).toBe(false);
    expect(playback({ distance: 60, oddFrame: true }).animateFrame).toBe(true);
    expect(playback({ distance: 40, oddFrame: false }).animateFrame).toBe(true);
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
