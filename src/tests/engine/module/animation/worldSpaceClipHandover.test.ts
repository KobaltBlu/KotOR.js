/**
 * @jest-environment node
 *
 * Endar Spire wake-up: the player gets up in a world-space CUT clip, idles for
 * a moment, then Trask speaks and they listen. Idle moves cutscenedummy back
 * to the creature; listen has no keys on it. When idle blended in and was cut
 * short, the body stayed partway between the two, metres from the player.
 */
import { describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/runtime/ModuleLoadCoordinator", () => ({
  ModuleLoadCoordinator: { LoadModuleWithAreaTransitionFade: jest.fn() },
}));
jest.mock("@core/filesystem/ConfigClient", () => ({ ConfigClient: { get: jest.fn(() => false) } }));

import "@engine/module/Trigger";
import { Node } from "@gpu";
import { Quaternion, Vector3 } from "@math";
import { OdysseyModelControllerType as Type } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelAnimation } from "@engine/odyssey";
import { OdysseyModelAnimationManager } from "@engine/odyssey/OdysseyModelAnimationManager";
import { PositionController } from "@engine/odyssey/controllers/PositionController";
import { CreatureAnimationService } from "@engine/module/creature/CreatureAnimationService";
import { setDefaultRuntimeContext } from "@engine/runtime/context/defaultRuntimeContext";
import { createTestRuntimeContext } from "@engine/runtime/context/createTestRuntimeContext";
import { EngineMode } from "@engine/enums/engine/EngineMode";

const DUMMY = "cutscenedummy";

function clip(name: string, keyed: Record<string, [number, number, number]>): OdysseyModelAnimation {
  const nodes = Object.entries(keyed).map(([part, [x, y, z]]) => {
    const c: any = new PositionController({ type: Type.Position, frameCount: 1, columnCount: 3 } as never);
    c.type = Type.Position; c.frameCount = 1; c.data = [{ time: 0, x, y, z }];
    return { name: part, nodeNumber: -1, nodeType: 1, controllers: new Map([[Type.Position, c]]) };
  });
  return Object.assign(Object.create(OdysseyModelAnimation.prototype), {
    type: "OdysseyModelAnimation", name, length: 5, transition: 1, positionScale: 1, events: [], nodes,
    _position: new Vector3(), _quaternion: new Quaternion(),
  });
}

const part = (name: string) => Object.assign(new Node() as any, {
  name, nodeType: 1, controllers: new Map(), controllerHelpers: {},
  odysseyModelNode: { position: new Vector3(), quaternion: new Quaternion() },
});

function sleeper() {
  const dummy = part(DUMMY), root = part("rootdummy");
  const model: any = {
    position: new Vector3(), quaternion: new Quaternion(),
    bonesInitialized: true, animateFrame: true, animLoops: [], Scale: 1, skins: [], playEvent: jest.fn(),
    nodes: new Map([[DUMMY, dummy], ["rootdummy", root]]), nodesById: [],
  };
  model.animationManager = new OdysseyModelAnimationManager(model);
  model.playAnimation = (anim: OdysseyModelAnimation, loop: boolean) =>
    model.animationManager.setCurrentAnimation(anim, { ...model.animationManager.createAnimationState(), loop });
  const host: any = {
    model, speed: 0,
    container: { position: new Vector3(15.42, 20.12, -1.27), quaternion: new Quaternion() },
  };
  setDefaultRuntimeContext(createTestRuntimeContext({ getMode: () => EngineMode.DIALOG } as any));
  const service = new CreatureAnimationService(host);
  /** A frame of the creature's update: the clip it wants, its placement, then its pose. */
  const frame = (count = 1) => {
    for (let i = 0; i < count; i++) {
      service.updateDialogAnimation();
      service.updateWorldSpaceAnimationPose();
      model.animationManager.update(1 / 60);
    }
  };
  return { dummy, root, host, model, service, frame };
}

const wake = () => clip("cut001w", { [DUMMY]: [18, 11, -0.6], rootdummy: [0, 0, 1] });
const idle = () => clip("pause1", { [DUMMY]: [0, 0, 0], rootdummy: [0, 0, 1] });
const listen = () => clip("listen", { rootdummy: [0, 0, 1.1] });

describe("moving between a world-space clip and the creature's own", () => {
  it("starts the clip where the area places it, without sliding there", () => {
    const { dummy, service, frame } = sleeper();
    service.dialogPlayOdysseyAnimation(wake(), 1200);
    frame();
    expect(dummy.position.toArray()).toEqual([18, 11, -0.6]);
  });

  it("puts the body back on the creature even when listening cuts idle short", () => {
    const { dummy, host, model, service, frame } = sleeper();
    service.dialogPlayOdysseyAnimation(wake(), 1200);
    frame(10);
    host.dialogAnimation = null;
    model.playAnimation(idle(), true);
    frame();
    expect(dummy.position.length()).toBe(0);
    frame(15);
    model.playAnimation(listen(), true);
    frame(60);
    expect(dummy.position.length()).toBe(0);
  });

  it("puts the body back when listening follows the clip directly", () => {
    const { dummy, host, model, service, frame } = sleeper();
    service.dialogPlayOdysseyAnimation(wake(), 1200);
    frame(10);
    host.dialogAnimation = null;
    model.playAnimation(listen(), true);
    frame();
    expect(dummy.position.length()).toBe(0);
  });

  it("still blends the clips after that", () => {
    const { root, host, model, service, frame } = sleeper();
    service.dialogPlayOdysseyAnimation(wake(), 1200);
    frame(10);
    host.dialogAnimation = null;
    model.playAnimation(idle(), true);
    frame(5);
    model.playAnimation(listen(), true);
    frame();
    expect(root.position.z).toBeGreaterThan(1);
    expect(root.position.z).toBeLessThan(1.1);
  });
});
