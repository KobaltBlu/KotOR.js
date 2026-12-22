/**
 * Movement commit must refresh cull AABB so isOnScreen tracks live position.
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Node } from '@gpu';
import { Box3, Sphere, Vector3 } from "@math";

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    PartyManager: { party: [] as any[] },
    module: undefined as any,
    debug: {},
    viewportFrustum: {
      intersectsSphere: (sphere: Sphere) => {
        // Visible only if sphere center is near (10, 0, 0)
        return Math.abs(sphere.center.x - 10) < 2;
      },
    },
  },
}));

jest.mock("@core/utility/BitWise", () => ({
  BitWise: {
    InstanceOfObject: (v: unknown) => !!v,
    InstanceOf: () => true,
  },
}));

jest.mock("@engine/module/guards/isCreature", () => ({
  isCreature: () => true,
}));

import { commitMovement } from "@engine/movement/movementCommitter";
import {
  advanceMovementFrame,
} from "@engine/movement/creatureMovementState";
import {
  MovementSource,
  MovementStatus,
} from "@engine/movement/types";
import type { Creature } from "@engine/module/creature/Creature";

describe("movement commit cull bounds", () => {
  it("refreshes box so isOnScreen uses live position, not spawn AABB", () => {
    advanceMovementFrame();
    const box = new Box3(
      new Vector3(-0.5, -0.5, -0.5),
      new Vector3(0.5, 0.5, 0.5)
    );
    const container = new Node();
    container.position.set(0, 0, 0);
    const creature = {
      id: 1,
      position: container.position,
      container,
      box,
      sphere: new Sphere(),
      force: 0,
      speed: 0,
      blockingTimer: 0,
      collisionTimer: 0,
      collisionMatrixDirty: false,
      collisionBoundsDirty: false,
      markCollisionMatrixDirty(reason?: string){
        creature.collisionMatrixDirty = true;
      },
      computeBoundingBox(){
        // Simulate refreshObjectBounds: world box follows container position
        const p = creature.position;
        creature.box.set(
          new Vector3(p.x - 0.5, p.y - 0.5, p.z - 0.5),
          new Vector3(p.x + 0.5, p.y + 0.5, p.z + 0.5)
        );
        creature.collisionMatrixDirty = false;
        return creature.box;
      },
      isOnScreen(){
        if(creature.collisionMatrixDirty || creature.collisionBoundsDirty){
          creature.computeBoundingBox();
        }
        creature.box.getBoundingSphere(creature.sphere);
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { GameState } = require("@engine/runtime/GameState");
        return GameState.viewportFrustum.intersectsSphere(creature.sphere);
      },
    };

    // Spawn at origin — frustum cares about x≈10
    expect(creature.isOnScreen()).toBe(false);

    commitMovement(
      creature as unknown as Creature,
      {
        source: MovementSource.Walk,
        status: MovementStatus.Moving,
        origin: new Vector3(0, 0, 0),
        finalPosition: new Vector3(10, 0, 0),
        acceptedDisplacement: new Vector3(10, 0, 0),
        actualDistance: 10,
      },
      { delta: 0.1 }
    );

    expect(creature.position.x).toBeCloseTo(10);
    expect(creature.isOnScreen()).toBe(true);
    // Box center should have moved with the creature
    const center = new Vector3();
    creature.box.getCenter(center);
    expect(center.x).toBeCloseTo(10);
  });
});
