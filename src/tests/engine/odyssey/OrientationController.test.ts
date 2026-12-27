/**
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import { Quaternion } from "@math";
import "@engine/module";
import { OrientationController } from "@engine/odyssey/controllers/OrientationController";

describe("OrientationController", () => {
  it("straightens the node on a key of no rotation, whatever its rest pose", () => {
    const controller = new OrientationController({ data: [], frameCount: 0 } as never);
    const rest = { data: [new Quaternion(0, 0, 1, 0)] };
    const manager = { markNodeTransformDirty: (): void => undefined, modelNode: { controllerHelpers: { hasOrientation: true, orientation: rest }, quaternion: new Quaternion(0, 1, 0, 0) } } as never as { modelNode: { quaternion: Quaternion } };
    const anim = { _quaternion: new Quaternion() } as never;
    const key = { x: 0, y: 0, z: 0, w: 1 } as never;
    const out = new Quaternion(1, 0, 0, 0);
    controller.sampleOrientationFrame(manager as never, anim, key, out);
    expect(out.toArray()).toEqual([0, 0, 0, 1]);
    controller.setFrame(manager as never, anim, key);
    expect(manager.modelNode.quaternion.toArray()).toEqual([0, 0, 0, 1]);
  });
});
