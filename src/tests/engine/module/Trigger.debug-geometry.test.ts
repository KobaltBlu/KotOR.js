/**
 * @jest-environment node
 *
 * Triggers and encounters build their bounds from polygon points and hand the
 * polygon to DebugDraw instead of building a three mesh. Encounters used to get
 * an empty geometry; they now have a real polygon.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const mockGameState: any = { group: { triggers: { add: jest.fn() } } };
jest.mock("@engine/runtime/GameState", () => ({ GameState: mockGameState }));
jest.mock("@engine/nwscript/NWScript", () => ({ NWScript: {} }));
jest.mock("@engine/runtime/ModuleLoadCoordinator", () => ({
  ModuleLoadCoordinator: { LoadModuleWithAreaTransitionFade: jest.fn() },
}));
jest.mock("@core/filesystem/ConfigClient", () => ({
  ConfigClient: { get: jest.fn(() => false) },
}));

import { Trigger } from "@engine/module/Trigger";
import { Encounter } from "@engine/module/encounter/Encounter";
import { DebugDraw, DebugDrawChannel } from "@engine/debug/DebugDraw";
import { ModuleTriggerType } from "@core/enums/module/ModuleTriggerType";

const square = () => [new Vector3(0, 0, 0), new Vector3(4, 0, 0), new Vector3(4, 2, 0.5), new Vector3(0, 2, 0)];

describe("Trigger / Encounter debug geometry", () => {
  it("Trigger box is the polygon bounds under the container transform, ±100 z", () => {
    const trigger = new Trigger();
    trigger.vertices = square();
    trigger.type = ModuleTriggerType.TRANSITION;
    trigger.container.position.set(10, 20, 1);
    trigger.container.updateMatrixWorld(true);

    trigger.buildGeometry();

    expect(trigger.box.min.toArray()).toEqual([10, 20, -99]);
    expect(trigger.box.max.toArray()).toEqual([14, 22, 101.5]);
    const entry = DebugDraw.get(trigger.debugDrawId);
    expect(entry?.kind).toBe("polygon");
    expect(entry?.channel).toBe(DebugDrawChannel.TRIGGERS);
    expect(entry?.visible).toBe(false);
    expect((entry as any).color).toBe(0x00ff00);
    // The polygon follows the container live.
    expect(entry?.matrix).toBe(trigger.container.matrixWorld);

    trigger.destroy();
    expect(DebugDraw.has(trigger.debugDrawId)).toBe(false);
  });

  it("Encounter box is the world-space polygon bounds and the polygon is drawable", () => {
    const encounter = new Encounter();
    encounter.vertices = square();

    encounter.buildGeometry();

    expect(encounter.box.min.toArray()).toEqual([0, 0, -100]);
    expect(encounter.box.max.toArray()).toEqual([4, 2, 100.5]);
    const entry = DebugDraw.get(encounter.debugDrawId) as any;
    expect(entry.kind).toBe("polygon");
    expect(entry.points).toHaveLength(4);
    expect(entry.matrix).toBeUndefined();

    encounter.destroy();
    expect(DebugDraw.has(encounter.debugDrawId)).toBe(false);
  });

  it("the generic bounds refresh keeps the polygon box instead of emptying it", () => {
    // The first frame refreshes bounds while the dirty flags are set. The
    // containers hold no mesh, so a mesh-based refresh would empty the box and
    // enter/exit tests (XY containment on box) would never fire.
    const trigger = new Trigger();
    trigger.vertices = square();
    trigger.container.position.set(10, 20, 1);
    trigger.buildGeometry();
    trigger.collisionBoundsDirty = true;
    trigger.collisionMatrixDirty = true;
    expect(trigger.computeBoundingBox().isEmpty()).toBe(false);
    expect(trigger.box.min.toArray()).toEqual([10, 20, -99]);
    expect(trigger.isInsideBoundingBox({ position: new Vector3(12, 21, 0) } as any)).toBe(true);
    trigger.destroy();

    const encounter = new Encounter();
    encounter.vertices = square();
    encounter.buildGeometry();
    encounter.collisionBoundsDirty = true;
    expect(encounter.computeBoundingBox().isEmpty()).toBe(false);
    expect(encounter.box.max.toArray()).toEqual([4, 2, 100.5]);
    encounter.destroy();
  });
});
