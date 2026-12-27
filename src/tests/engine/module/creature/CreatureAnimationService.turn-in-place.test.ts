/**
 * @jest-environment node
 *
 * Creatures step round with their feet when they turn on the spot, standing,
 * fighting or in conversation, and the step plays out after the turn ends.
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
jest.mock("@engine/runtime/context/defaultRuntimeContext", () => ({
  ...(jest.requireActual("@engine/runtime/context/defaultRuntimeContext") as object),
  getDefaultRuntimeContext: () => ({ getMode: () => mockMode }),
}));

import "@engine/module/Trigger";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { ModuleCreatureAnimState } from "@core/enums/module/ModuleCreatureAnimState";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { Creature } from "@engine/module/creature/Creature";
import { CreatureAnimationService } from "@engine/module/creature/CreatureAnimationService";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";

var mockMode: EngineMode;

const S = ModuleCreatureAnimState;
const still = { looping: true, fireforget: false, stationary: true };
const once = { looping: false, fireforget: true, stationary: true };
const ROWS: Record<number, any> = {
  [S.PAUSE]: { name: "pause1", ...still, pause: true },
  [S.READY]: { name: "g0r1", ...still, pause: true },
  [S.TALK_NORMAL]: { name: "tlknorm", ...still },
  [S.LISTEN]: { name: "listen", ...still },
  [S.HEAD_TURN_LEFT]: { name: "hturnl", ...once },
  [S.WALKING]: { name: "walk", looping: true, fireforget: false, stationary: false },
  [S.TURN_LEFT]: { name: "turnleft", ...once },
  [S.TURN_RIGHT]: { name: "turnright", ...once },
};

describe("turning on the spot", () => {
  let host: any;
  let clip: string;
  let clips: Map<string, unknown>;

  beforeEach(() => {
    mockMode = EngineMode.INGAME;
    clip = "";
    clips = new Map(Object.values(ROWS).map((row) => [row.name, {}]));
    const model: any = Object.create(GpuOdysseyModel.prototype);
    Object.defineProperty(model, "animationManager", {
      value: { isLeadingBaseNamed: (name: string) => name === clip },
    });
    Object.defineProperty(model, "odysseyAnimationMap", { get: () => clips });
    model.getAnimationName = () => clip;
    model.playAnimation = (name: string) => { clip = name; };
    host = Object.create(Creature.prototype);
    Object.assign(host, {
      objectType: GameObjectType.Creature, model, speed: 0, turning: 0,
      combatData: { combatState: false },
      creatureAppearance: { modeltype: "F" },
      animationState: { index: S.PAUSE, animation: ROWS[S.PAUSE], started: false, speed: 1 },
    });
    host.isDead = () => false;
    host.isDebilitated = () => false;
    host.isSimpleCreature = () => host.creatureAppearance.modeltype === "S";
    host.animationConstantToAnimation = (id: number) => ROWS[id];
    host.syncAnimationFlagSideEffects = () => {};
    host.animationService = new CreatureAnimationService(host);
    host.resetOverlayAnimationState();
  });

  const frames = (count = 3) => {
    for(let i = 0; i < count; i++){
      host.animationService.updateAnimationState();
      host.animationService.updateStationaryTurnAnimation();
    }
  };
  const clipEnds = () => { clip = ""; frames(); };

  it("steps left for a counter-clockwise turn and right for a clockwise one", () => {
    host.turning = 1;
    frames();
    expect(clip).toBe("turnleft");
    host.turning = 0;
    clipEnds();
    host.turning = -1;
    frames();
    expect(clip).toBe("turnright");
  });

  it("plays the step out after the body has finished turning, then stands", () => {
    host.turning = 1;
    frames();
    host.turning = 0;
    frames(20);
    expect(clip).toBe("turnleft");
    clipEnds();
    expect(clip).toBe("pause1");
  });

  it("steps again when the turn outlasts the clip", () => {
    host.turning = 1;
    frames();
    clipEnds();
    expect(clip).toBe("turnleft");
  });

  it.each([["talking", S.TALK_NORMAL], ["listening", S.LISTEN]])("steps round while %s, then carries on with it", (_what, pose) => {
    mockMode = EngineMode.DIALOG;
    host.setAnimationState(pose);
    frames();
    host.turning = 1;
    frames();
    expect(clip).toBe("turnleft");
    host.turning = 0;
    clipEnds();
    expect(clip).toBe(ROWS[pose].name);
  });

  it("steps round in a fight and goes back to the ready stance", () => {
    host.combatData.combatState = true;
    host.setAnimationState(S.READY);
    host.turning = -1;
    frames();
    expect(clip).toBe("turnright");
    host.turning = 0;
    clipEnds();
    expect(clip).toBe("g0r1");
  });

  it("cuts an idle glance short", () => {
    host.setAnimationState(S.HEAD_TURN_LEFT);
    frames();
    host.turning = 1;
    frames();
    expect(clip).toBe("turnleft");
  });

  it("leaves walking alone", () => {
    host.setAnimationState(S.WALKING);
    host.turning = 1;
    frames();
    expect(clip).toBe("walk");
  });

  it("lets beasts, and models without the clip, just pivot", () => {
    host.turning = 1;
    host.creatureAppearance.modeltype = "S";
    frames();
    expect(clip).toBe("pause1");
    host.creatureAppearance.modeltype = "F";
    clips.delete("turnleft");
    frames();
    expect(clip).toBe("pause1");
  });

  it("leaves a scene's own clip alone", () => {
    mockMode = EngineMode.DIALOG;
    host.dialogAnimation = {};
    host.turning = 1;
    frames();
    expect(host.animationState.index).toBe(S.PAUSE);
  });
});
