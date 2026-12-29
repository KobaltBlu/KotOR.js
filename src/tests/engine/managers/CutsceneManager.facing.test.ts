/**
 * @jest-environment node
 *
 * Endar Spire: Trask answers the comlink and the picture cuts to Carth on the
 * bridge, speaking to a player 140 m away. Carth already faces the right way
 * when the shot opens.
 */
import { describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/runtime/ModuleLoadCoordinator", () => ({
  ModuleLoadCoordinator: { LoadModuleWithAreaTransitionFade: jest.fn() },
}));
jest.mock("@core/filesystem/ConfigClient", () => ({ ConfigClient: { get: jest.fn(() => false) } }));

import "@engine/module/Trigger";
import { Euler, Vector3 } from "@math";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { CutsceneMode } from "@core/enums/dialog/CutsceneMode";
import { DLGConversationType } from "@core/enums/dialog/DLGConversationType";
import { CutsceneManager } from "@engine/managers/CutsceneManager";
import { Creature } from "@engine/module/creature/Creature";
import { CreatureAnimationService } from "@engine/module/creature/CreatureAnimationService";
import { yawToward } from "@engine/movement/facing";

const DEG = Math.PI / 180;

function person(x: number, y: number, yaw: number): any {
  const creature: any = Object.create(Creature.prototype);
  Object.defineProperty(creature, "position", { value: new Vector3(x, y, 0) });
  Object.defineProperty(creature, "rotation", { value: new Euler(0, 0, yaw) });
  Object.assign(creature, {
    objectType: GameObjectType.Creature | GameObjectType.GameObject,
    headTrackingEnabled: true, headMaxHorizontalAngle: 30 * DEG,
    lockDialogOrientation: false, orientOnClick: true,
  });
  creature.markCollisionMatrixDirty = () => {};
  creature.animationService = new CreatureAnimationService(creature);
  return creature;
}

function line(speaker: any, listener: any, mode = CutsceneMode.DIALOG, type = DLGConversationType.CONVERSATION) {
  const manager = CutsceneManager as any;
  manager.dialog = { getConversationType: () => type };
  manager.cutsceneMode = mode;
  manager.currentEntry = { speaker, listener };
  manager.faceConversationPartners();
}

describe("facing in a conversation", () => {
  const carth = () => person(35.16, 161.43, 135 * DEG);

  it("has Carth facing the far-off player from the first frame", () => {
    const speaker = carth(), player = person(18, 21, 0);
    line(speaker, player);
    expect(speaker.rotation.z).toBeCloseTo(yawToward(35.16, 161.43, 18, 21) + 2 * Math.PI, 5);
    expect(speaker.facingAnim).toBe(false);
    expect(speaker.lookAtObject).toBeUndefined();
  });

  it("lets the head do the looking when someone near is within its reach", () => {
    const speaker = person(0, 0, 20 * DEG), player = person(0, 3, 180 * DEG);
    line(speaker, player);
    expect(speaker.rotation.z).toBeCloseTo(20 * DEG, 6);
    expect(speaker.lookAtObject).toBe(player);
    expect(player.lookAtObject).toBe(speaker);
  });

  it("turns the body the rest of the way, at once", () => {
    const speaker = person(0, 0, 90 * DEG), player = person(0, 3, 180 * DEG);
    line(speaker, player);
    expect(speaker.rotation.z).toBeCloseTo(31 * DEG, 6);
    expect(speaker.facingAnim).toBe(false);
  });

  it("turns the whole body when the head can't follow", () => {
    const speaker = person(0, 0, 90 * DEG), player = person(0, 3, 180 * DEG);
    speaker.headTrackingEnabled = false;
    line(speaker, player);
    expect(speaker.rotation.z).toBeCloseTo(0, 6);
  });

  it("leaves bodies alone when a script locked them or the scene is animated", () => {
    const locked = person(0, 0, 90 * DEG), player = person(0, 3, 180 * DEG);
    locked.lockDialogOrientation = true;
    line(locked, player);
    expect(locked.rotation.z).toBeCloseTo(90 * DEG, 6);
    const actor = person(0, 0, 90 * DEG);
    line(actor, player, CutsceneMode.ANIMATED);
    expect(actor.rotation.z).toBeCloseTo(90 * DEG, 6);
  });
});
