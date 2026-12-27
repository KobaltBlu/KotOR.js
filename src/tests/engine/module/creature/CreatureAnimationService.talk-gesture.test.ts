/**
 * @jest-environment node
 *
 * Talk and listen gestures play over the current pose. animations.2da does not
 * flag their rows as overlays, so checking the flag left them never starting:
 * a script or cue asking for "talk, forceful" showed a creature standing still.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/runtime/ModuleLoadCoordinator", () => ({
  ModuleLoadCoordinator: { LoadModuleWithAreaTransitionFade: jest.fn() },
}));
jest.mock("@core/filesystem/ConfigClient", () => ({
  ConfigClient: { get: jest.fn(() => false) },
}));

import "@engine/module/Trigger";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { ActionStatus } from "@core/enums/actions/ActionStatus";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { ActionPlayAnimation } from "@engine/actions/ActionPlayAnimation";
import { Creature } from "@engine/module/creature/Creature";
import { CreatureAnimationService } from "@engine/module/creature/CreatureAnimationService";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";

const TALK = ModuleCreatureAnimState.TALK_FORCEFUL;
const ROWS: Record<number, any> = {
  [ModuleCreatureAnimState.PAUSE]: { name: "pause1", overlay: "0", looping: "1" },
  [ModuleCreatureAnimState.LISTEN]: { name: "listen", overlay: "0", looping: "1" },
  [ModuleCreatureAnimState.TALK_SAD]: { name: "tlksad", overlay: "0", looping: "1" },
  [TALK]: { name: "tlkforce", overlay: "0", looping: "1" },
};

function makeModel() {
  const model: any = Object.create(GpuOdysseyModel.prototype);
  const manager: any = {
    currentAnimation: { name: "pause1" },
    overlayAnimation: undefined,
    isLeadingBaseNamed: (name: string) => name === "pause1",
    stopOverlayAnimation: jest.fn(() => { manager.overlayAnimation = undefined; }),
  };
  Object.defineProperty(model, "animationManager", { value: manager });
  model.playOverlayAnimation = jest.fn((name: string) => { manager.overlayAnimation = { name }; });
  model.playAnimation = jest.fn();
  return model;
}

describe("talk and listen gestures", () => {
  let host: any;
  beforeEach(() => {
    host = Object.create(Creature.prototype);
    Object.assign(host, {
      objectType: GameObjectType.Creature,
      model: makeModel(),
      combatData: { combatState: false },
      speed: 0,
      animationState: { index: ModuleCreatureAnimState.PAUSE, animation: ROWS[ModuleCreatureAnimState.PAUSE], started: true, speed: 1 },
    });
    host.isDead = () => false;
    host.isDebilitated = () => false;
    host.animationConstantToAnimation = (id: number) => ROWS[id];
    host.syncAnimationFlagSideEffects = () => {};
    host.getAnimationLength = () => 7.5;
    host.isSimpleCreature = () => false;
    host.animationService = new CreatureAnimationService(host);
    host.resetOverlayAnimationState();
  });

  const play = (seconds: number, speed = 1) => {
    const action = new ActionPlayAnimation();
    action.setParameter(0, ActionParameterType.INT, TALK);
    action.setParameter(1, ActionParameterType.FLOAT, speed);
    action.setParameter(2, ActionParameterType.FLOAT, seconds);
    action.owner = host;
    return action;
  };

  it("starts on the model although its table row is not flagged as an overlay", () => {
    expect(play(0).update(0.1)).toBe(ActionStatus.IN_PROGRESS);
    host.animationService.updateAnimationState();
    expect(host.model.playOverlayAnimation).toHaveBeenCalledTimes(1);
    expect(host.model.playOverlayAnimation).toHaveBeenCalledWith("tlkforce", ROWS[TALK], expect.any(Number));
  });

  it.each([[0, 7.5], [2, 2]])("ends with its action (duration %s)", (duration, end) => {
    const action = play(duration);
    action.update(0.1);
    host.animationService.updateAnimationState();
    expect(host.model.animationManager.overlayAnimation).toBeDefined();
    expect(action.update(end)).toBe(ActionStatus.COMPLETE);
    expect(host.model.animationManager.overlayAnimation).toBeUndefined();
    expect(host.overlayAnimationState.animationIndex).toBe(-1);
  });

  it("takes half as long at double speed", () => {
    const action = play(0, 2);
    expect(action.update(3.7)).toBe(ActionStatus.IN_PROGRESS);
    expect(action.update(0.1)).toBe(ActionStatus.COMPLETE);
  });

  it("plays once through when its duration is negative", () => {
    const action = play(-1);
    expect(action.update(0.1)).toBe(ActionStatus.IN_PROGRESS);
    expect(action.update(7.5)).toBe(ActionStatus.COMPLETE);
    expect(host.overlayAnimationState.animationIndex).toBe(-1);
  });

  it("keeps going when not played by an action, until the next animation", () => {
    host.applyAnimationByMode(TALK);
    host.animationService.updateAnimationState();
    host.animationService.updateAnimationState();
    expect(host.model.animationManager.overlayAnimation).toBeDefined();
    host.setAnimationState(ModuleCreatureAnimState.PAUSE);
    expect(host.model.animationManager.overlayAnimation).toBeUndefined();
  });

  it("one gesture takes over from another, and an old action does not end the new one", () => {
    const action = play(2);
    action.update(0.1);
    host.animationService.updateAnimationState();
    host.applyAnimationByMode(ModuleCreatureAnimState.TALK_SAD);
    expect(host.model.animationManager.stopOverlayAnimation).toHaveBeenCalledTimes(1);
    host.animationService.updateAnimationState();
    action.update(2);
    expect(host.model.animationManager.overlayAnimation.name).toBe("tlksad");
  });
});
