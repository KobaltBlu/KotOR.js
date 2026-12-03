/**
 * @jest-environment node
 *
 * Chargen and party-selection previews are creatures shown in GUI 3D views,
 * which leave game objects' models to their owners: the creature's update
 * outside gameplay must advance its model so the pause clips play.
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

function preview(bonesInitialized: boolean){
  const model = Object.assign(Object.create(GpuOdysseyModel.prototype), {
    bonesInitialized, update: jest.fn(),
  }) as GpuOdysseyModel & { update: jest.Mock };
  new CreatureAnimationService({ model } as any).updatePreviewModel(0.25);
  return model;
}

describe("CreatureAnimationService preview model", () => {
  it("advances a menu preview's model by the frame delta", () => {
    expect(preview(true).update).toHaveBeenCalledWith(0.25);
  });

  it("waits until the model's bones are bound", () => {
    expect(preview(false).update).not.toHaveBeenCalled();
  });

  it("ignores a creature without a GPU model", () => {
    expect(() => new CreatureAnimationService({ model: undefined } as any).updatePreviewModel(0.25)).not.toThrow();
  });
});
