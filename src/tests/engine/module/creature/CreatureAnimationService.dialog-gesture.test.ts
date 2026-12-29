/**
 * @jest-environment node
 *
 * A one-shot gesture on a conversation line (a wave, a nod, a shrug) plays once
 * and the creature then idles until the next line. Looping poses keep going.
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

const PAUSE = ModuleCreatureAnimState.PAUSE;
const GREETING = 10029 as ModuleCreatureAnimState;
const WORSHIP = 10033 as ModuleCreatureAnimState;
const ROWS: Record<number, any> = {
  [PAUSE]: { name: "pause1", looping: true, fireforget: false, stationary: true, pause: true },
  [GREETING]: { name: "greeting", looping: false, fireforget: true, stationary: true },
  [WORSHIP]: { name: "meditate", looping: true, fireforget: false, stationary: true },
};

describe("gestures on a conversation line", () => {
  let host: any;
  let clip: string;
  let played: string[];

  beforeEach(() => {
    mockMode = EngineMode.DIALOG;
    clip = "";
    played = [];
    const model: any = Object.create(GpuOdysseyModel.prototype);
    Object.defineProperty(model, "animationManager", {
      value: { isLeadingBaseNamed: (name: string) => name === clip },
    });
    model.getAnimationName = () => clip;
    model.playAnimation = (name: string) => { clip = name; played.push(name); };
    host = Object.create(Creature.prototype);
    Object.assign(host, {
      objectType: GameObjectType.Creature,
      model,
      combatData: { combatState: false },
      speed: 0,
      animationState: { index: PAUSE, animation: ROWS[PAUSE], started: false, speed: 1 },
    });
    host.isDead = () => false;
    host.isDebilitated = () => false;
    host.animationConstantToAnimation = (id: number) => ROWS[id];
    host.syncAnimationFlagSideEffects = () => {};
    host.isSimpleCreature = () => false;
    host.animationService = new CreatureAnimationService(host);
    host.resetOverlayAnimationState();
  });

  /** Runs a few frames, then lets the current clip reach its end. */
  const playToEnd = () => {
    for(let i = 0; i < 3; i++) host.animationService.updateAnimationState();
    clip = "";
    for(let i = 0; i < 3; i++) host.animationService.updateAnimationState();
  };

  it("plays a one-shot gesture once, then idles for the rest of the line", () => {
    host.setAnimationState(GREETING);
    playToEnd();
    playToEnd();
    expect(played.filter((name) => name === "greeting")).toHaveLength(1);
    expect(clip).toBe("pause1");
    expect(host.animationState.index).toBe(PAUSE);
  });

  it("plays it again when the next line asks for it", () => {
    host.setAnimationState(GREETING);
    playToEnd();
    host.setAnimationState(GREETING);
    playToEnd();
    expect(played.filter((name) => name === "greeting")).toHaveLength(2);
  });

  it("holds a looping pose until the next line", () => {
    host.setAnimationState(WORSHIP);
    playToEnd();
    expect(clip).toBe("meditate");
    expect(host.animationState.index).toBe(WORSHIP);
  });
});
