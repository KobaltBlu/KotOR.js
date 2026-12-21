/**
 * @jest-environment node
 *
 * World-space dialog CUT clips (cut###w / cut###wl) key the actor's
 * cutscenedummy in area coordinates, so the model is drawn from the world
 * origin while one plays. TSL 101PER: Kreia's stuntman stands at
 * WP_KREIA_SPAWN1 facing about 1.5 rad and plays cut002w (id 1201) to get up
 * off the slab at (-21.99, 12.3). Played in her own rotated frame, the clip
 * put her between the slabs, turned the wrong way.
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
import { Matrix4, Quaternion, Vector3 } from "@math";
import { OdysseyModelAnimation } from "@engine/odyssey";
import { CreatureAnimationService } from "@engine/module/creature/CreatureAnimationService";
import { setDefaultRuntimeContext } from "@engine/runtime/context/defaultRuntimeContext";
import { createTestRuntimeContext } from "@engine/runtime/context/createTestRuntimeContext";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import {
  applyWorldOriginPose,
  isWorldDialogStuntAnimation,
} from "@engine/module/animation/world-space-dialog-animation";

const Z = new Vector3(0, 0, 1);

function stuntman() {
  const container = {
    position: new Vector3(-24.43, 11.63, 9.12),
    quaternion: new Quaternion().setFromAxisAngle(Z, 1.534),
  };
  const model: any = {
    position: new Vector3(),
    quaternion: new Quaternion(),
    animationManager: { currentAnimation: undefined as unknown },
    playAnimation: jest.fn((anim: unknown) => { model.animationManager.currentAnimation = anim; }),
  };
  return { container, model };
}

/** Where a point in the model's own space lands in the world. */
function toWorld(container: any, model: any, p: Vector3) {
  const scale = new Vector3(1, 1, 1);
  const parent = new Matrix4().compose(container.position, container.quaternion, scale);
  const local = new Matrix4().compose(model.position, model.quaternion, scale);
  return p.clone().applyMatrix4(parent.multiply(local));
}

describe("world-space dialog CUT animations", () => {
  it("covers the w and wl CUT bands only", () => {
    expect(isWorldDialogStuntAnimation(1201)).toBe(true);
    expect(isWorldDialogStuntAnimation(0x4b0)).toBe(true);
    expect(isWorldDialogStuntAnimation(0x52f)).toBe(true);
    expect(isWorldDialogStuntAnimation(0x640)).toBe(true);
    expect(isWorldDialogStuntAnimation(0x6bf)).toBe(true);
    expect(isWorldDialogStuntAnimation(1000)).toBe(false);
    expect(isWorldDialogStuntAnimation(0x578)).toBe(false);
    expect(isWorldDialogStuntAnimation(10408)).toBe(false);
  });

  it("draws the model from the world origin under a turned creature", () => {
    const { container, model } = stuntman();
    applyWorldOriginPose(model, container);
    const dummy = new Vector3(-21.99, 12.3, 9.11);
    const world = toWorld(container, model, dummy);
    expect(world.x).toBeCloseTo(-21.99, 4);
    expect(world.y).toBeCloseTo(12.3, 4);
    expect(world.z).toBeCloseTo(9.11, 4);
  });

  it("plays a w clip from the origin and gives the model its pose back after", () => {
    const { container, model } = stuntman();
    const clip = Object.create(OdysseyModelAnimation.prototype) as OdysseyModelAnimation;
    const host: any = {
      model, container, speed: 0, action: undefined,
      dialogAnimation: undefined,
    };
    setDefaultRuntimeContext(createTestRuntimeContext({ getMode: () => EngineMode.DIALOG } as any));
    const service = new CreatureAnimationService(host);
    service.dialogPlayOdysseyAnimation(clip, 1201);
    service.updateDialogAnimation();

    const world = toWorld(container, model, new Vector3(1, 2, 3));
    expect(world.x).toBeCloseTo(1, 4);
    expect(world.y).toBeCloseTo(2, 4);
    expect(world.z).toBeCloseTo(3, 4);

    // The creature turns mid-clip: the clip stays put in the world.
    container.quaternion.setFromAxisAngle(Z, 0.4);
    service.updateWorldSpaceAnimationPose();
    expect(toWorld(container, model, new Vector3(1, 2, 3)).x).toBeCloseTo(1, 4);

    // Another animation takes over: the model gets its own pose back.
    model.animationManager.currentAnimation = Object.create(OdysseyModelAnimation.prototype);
    service.updateWorldSpaceAnimationPose();
    expect(model.position.length()).toBe(0);
    expect(model.quaternion.w).toBe(1);
    expect(host.worldSpaceAnimationPose).toBeUndefined();
  });

  it("holds a finished w clip in world space until the hold is released", () => {
    const { container, model } = stuntman();
    const clip = Object.create(OdysseyModelAnimation.prototype) as OdysseyModelAnimation;
    const host: any = {
      model, container, speed: 0, action: undefined,
      dialogAnimation: undefined, dialogWorldSpaceHold: false,
    };
    setDefaultRuntimeContext(createTestRuntimeContext({ getMode: () => EngineMode.DIALOG } as any));
    const service = new CreatureAnimationService(host);
    service.dialogPlayOdysseyAnimation(clip, 1201);
    service.updateDialogAnimation();
    expect(host.dialogWorldSpaceHold).toBe(true);

    // The clip ends with nothing after it: the last frame stays put.
    model.animationManager.currentAnimation = undefined;
    service.updateDialogAnimation();
    service.updateWorldSpaceAnimationPose();
    expect(host.dialogAnimation).toBeTruthy();
    expect(toWorld(container, model, new Vector3(1, 2, 3)).x).toBeCloseTo(1, 4);

    host.dialogWorldSpaceHold = false;
    service.updateWorldSpaceAnimationPose();
    expect(model.position.length()).toBe(0);
    expect(host.worldSpaceAnimationPose).toBeUndefined();
  });

  it("keeps the hold through the rest of the conversation", () => {
    const { container, model } = stuntman();
    const host: any = {
      model, container, speed: 0, action: undefined,
      dialogAnimation: null, dialogWorldSpaceHold: true,
    };
    setDefaultRuntimeContext(createTestRuntimeContext({ getMode: () => EngineMode.DIALOG } as any));
    new CreatureAnimationService(host).updateDialogAnimation();
    expect(host.dialogWorldSpaceHold).toBe(true);
  });

  it("releases the hold when the conversation is over", () => {
    const { container, model } = stuntman();
    const host: any = {
      model, container, speed: 0, action: undefined,
      dialogAnimation: { animation: {}, data: {}, started: true }, dialogWorldSpaceHold: true,
    };
    setDefaultRuntimeContext(createTestRuntimeContext({ getMode: () => EngineMode.GUI } as any));
    new CreatureAnimationService(host).updateDialogAnimation();
    expect(host.dialogAnimation).toBeNull();
    expect(host.dialogWorldSpaceHold).toBe(false);
  });

  it("leaves a local CUT clip in the creature's own frame", () => {
    const { container, model } = stuntman();
    const clip = Object.create(OdysseyModelAnimation.prototype) as OdysseyModelAnimation;
    const host: any = { model, container, speed: 0, action: undefined };
    setDefaultRuntimeContext(createTestRuntimeContext({ getMode: () => EngineMode.DIALOG } as any));
    const service = new CreatureAnimationService(host);
    service.dialogPlayOdysseyAnimation(clip, 1001);
    service.updateDialogAnimation();
    service.updateWorldSpaceAnimationPose();
    expect(model.position.length()).toBe(0);
    expect(host.worldSpaceAnimationPose).toBeUndefined();
  });
});
