/**
 * @jest-environment node
 *
 * Dialog CUT clips carry their animations.2da flags as '0' / '1' strings.
 * TSL's Citadel Station opening (231tel, "{player starts to wake}") plays
 * cut014 as a fire-forget clip; passing the string '0' as the loop flag
 * looped it forever, so WAIT_ANIM never cleared and the scene stalled with
 * the player stuck getting up.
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
import { OdysseyModelAnimation } from "@engine/odyssey";
import { CreatureAnimationService } from "@engine/module/creature/CreatureAnimationService";
import { setDefaultRuntimeContext } from "@engine/runtime/context/defaultRuntimeContext";
import { createTestRuntimeContext } from "@engine/runtime/context/createTestRuntimeContext";
import { EngineMode } from "@engine/enums/engine/EngineMode";

function playDialogClip(looping: unknown, fireforget: unknown) {
  const clip = Object.create(OdysseyModelAnimation.prototype) as OdysseyModelAnimation;
  const playAnimation = jest.fn();
  const host: any = {
    model: { animationManager: { currentAnimation: undefined }, playAnimation },
    speed: 0,
    action: undefined,
    dialogAnimation: { animation: clip, data: { name: "cut014", looping, fireforget, dialog: "1" }, started: false },
  };
  setDefaultRuntimeContext(createTestRuntimeContext({ getMode: () => EngineMode.DIALOG } as any));
  new CreatureAnimationService(host).updateDialogAnimation();
  return { playAnimation, clip, host };
}

describe("CreatureAnimationService dialog clips", () => {
  it("plays a fire-forget CUT clip once", () => {
    const { playAnimation, clip, host } = playDialogClip("0", "1");
    expect(playAnimation).toHaveBeenCalledWith(clip, false);
    expect(host.dialogAnimation.started).toBe(true);
  });

  it("loops a looping stunt clip", () => {
    expect(playDialogClip("1", "0").playAnimation).toHaveBeenCalledWith(expect.anything(), true);
    expect(playDialogClip(true, false).playAnimation).toHaveBeenCalledWith(expect.anything(), true);
  });
});
