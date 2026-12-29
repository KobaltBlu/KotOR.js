/**
 * @jest-environment node
 *
 * Animated cutscenes list who takes part. Each keeps the facing they had: a
 * clip played on the spot shows it, a clip placed in the area is drawn
 * unrotated from the world origin, and afterwards they stand as before.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockState: any = { PartyManager: { party: [] }, GameObjectManager: { GetConversationObjectByTag: jest.fn() } };
jest.mock("@engine/runtime/GameState", () => ({ GameState: mockState }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/runtime/ModuleLoadCoordinator", () => ({
  ModuleLoadCoordinator: { LoadModuleWithAreaTransitionFade: jest.fn() },
}));

import "@engine/module";
import { Euler, Quaternion, Vector3 } from "@math";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { DLGObject } from "@engine/dialog/DLGObject";
import { Creature } from "@engine/module/creature/Creature";
import { CreatureAnimationService } from "@engine/module/creature/CreatureAnimationService";
import { Placeable } from "@engine/module/Placeable";

const YAW = 2.1;

function standing(type: typeof Creature | typeof Placeable, objectType: number): any {
  const object: any = Object.create(type.prototype);
  const rotation = new Euler(0, 0, YAW);
  const position = new Vector3(15, 20, 1);
  Object.defineProperty(object, "position", { value: position });
  Object.defineProperty(object, "rotation", { value: rotation });
  Object.assign(object, {
    objectType: objectType | GameObjectType.GameObject,
    container: { position, rotation, quaternion: new Quaternion().setFromEuler(rotation) },
    model: { position: new Vector3(), quaternion: new Quaternion(), computeWorldBounds: (box: any) => box },
  });
  object.setCutsceneMode = jest.fn();
  object.markCollisionMatrixDirty = () => {};
  return object;
}

function cutscene(): DLGObject {
  const dialog = Object.create(DLGObject.prototype) as DLGObject;
  dialog.isAnimatedCutscene = true;
  return dialog;
}

const actor = (participant: string): any => ({ participant, resref: "", animations: [] });

describe("facing of those listed in an animated cutscene", () => {
  let creature: any;

  beforeEach(() => {
    creature = standing(Creature, GameObjectType.Creature);
    mockState.PartyManager.party = [creature];
    mockState.CutsceneManager = { playerInTalk: creature };
  });

  it("is kept by the player, the owner and anyone found by tag", async () => {
    const owner = standing(Creature, GameObjectType.Creature);
    const tagged = standing(Creature, GameObjectType.Creature);
    mockState.GameObjectManager.GetConversationObjectByTag.mockReturnValue(tagged);
    const dialog = cutscene();
    dialog.owner = owner;
    for (const name of ["PLAYER", "OWNER", "carth"]) {
      expect(await dialog.loadStuntActor(actor(name))).toBe(true);
    }
    for (const listed of [creature, owner, tagged]) {
      expect(listed.setCutsceneMode).toHaveBeenCalledWith(true);
      expect(listed.rotation.z).toBeCloseTo(YAW, 6);
    }
  });

  it("is kept by a placeable", async () => {
    const placeable = standing(Placeable, GameObjectType.Placeable);
    mockState.GameObjectManager.GetConversationObjectByTag.mockReturnValue(placeable);
    await cutscene().loadStuntActor(actor("bed"));
    expect(placeable.rotation.z).toBeCloseTo(YAW, 6);
  });

  it("does not turn a clip placed in the area, and shows again once it ends", async () => {
    await cutscene().loadStuntActor(actor("PLAYER"));
    const { model, container } = creature;
    const service = new CreatureAnimationService(creature);
    const drawn = () => container.quaternion.clone().multiply(model.quaternion);
    const drawnAt = () => model.position.clone().applyQuaternion(container.quaternion).add(container.position);

    const clip: any = { name: "cut001w" };
    model.animationManager = { currentAnimation: clip, completeBaseBlend: () => {} };
    service.beginWorldSpaceAnimation(clip);
    expect(drawn().angleTo(new Quaternion())).toBeCloseTo(0, 5);
    expect(drawnAt().length()).toBeCloseTo(0, 5);
    expect(creature.rotation.z).toBeCloseTo(YAW, 6);

    model.animationManager.currentAnimation = { name: "pause1" };
    service.updateWorldSpaceAnimationPose();
    expect(drawn().angleTo(container.quaternion)).toBeCloseTo(0, 5);
    expect(drawnAt().distanceTo(creature.position)).toBeCloseTo(0, 5);
  });
});
