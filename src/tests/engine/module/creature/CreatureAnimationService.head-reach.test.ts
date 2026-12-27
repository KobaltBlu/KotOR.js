/**
 * @jest-environment node
 *
 * A creature looks at its target with its head as far as the head turns, and
 * holds there when the target is farther round.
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
import { Matrix4, Vector3 } from "@math";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { CreatureAnimationService } from "@engine/module/creature/CreatureAnimationService";

const DEG = Math.PI / 180;

class Host {
  static HEAD_TRACKING_H_SPEED = Math.PI * 2;
  static HEAD_TRACKING_V_SPEED = Math.PI / 4;
  headTrackingEnabled = true;
  headTrackingAngle = 0;
  headTrackingPitch = 0;
  headMaxHorizontalAngle = 30 * DEG;
  headMaxVerticalAngle = 15 * DEG;
  rotation = { z: 0 };
  lookAtPosition = new Vector3();
  lookAtObject: any;
  model: GpuOdysseyModel;

  constructor(){
    const hturn = {
      rotation: { x: 0, z: 0 }, userData: {}, matrixWorld: new Matrix4(),
      getWorldPosition: (out: Vector3) => out.set(0, 0, 0),
    };
    this.model = Object.assign(Object.create(GpuOdysseyModel.prototype), {
      setHeadLook: jest.fn(), onNodesPosed: jest.fn(),
    });
    Object.defineProperty(this.model, "hturn_g", { value: hturn });
  }

  /** Stand the target `degrees` to the left of straight ahead (+Y), at eye height. */
  target(degrees: number){
    const at = new Vector3(-Math.sin(degrees * DEG) * 2, Math.cos(degrees * DEG) * 2, 0);
    this.lookAtObject = {
      isDead: () => false, position: at,
      getReticleNode: () => ({ getWorldPosition: (out: Vector3) => out.copy(at) }),
    };
  }
}

/** The head's yaw in degrees on each of `frames` frames with the target there. */
function look(host: Host, degrees: number, frames: number){
  host.target(degrees);
  const service = new CreatureAnimationService(host as any);
  const seen: number[] = [];
  for(let i = 0; i < frames; i++){
    service.updateHeadTracking(1 / 60);
    seen.push(host.headTrackingAngle / DEG);
  }
  return seen;
}

describe("head look at the edge of its reach", () => {
  it("follows a target within reach", () => {
    expect(look(new Host(), -26, 60).at(-1)).toBeCloseTo(-26);
  });

  it.each([-31, 31, -90, 90, -170, 170])("holds at the limit for a target %d degrees round", (degrees) => {
    expect(look(new Host(), degrees, 60).at(-1)).toBeCloseTo(Math.sign(degrees) * 30);
  });

  it("stays on a partner who drifts back and forth across the limit", () => {
    const host = new Host();
    look(host, -29.5, 60);
    for(const degrees of [-30.1, -29.8, -30.4, -29.1]){
      for(const yaw of look(host, degrees, 30)) expect(yaw).toBeLessThan(-29);
    }
  });
});
