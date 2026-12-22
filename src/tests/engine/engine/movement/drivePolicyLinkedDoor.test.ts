/**
 * Crossing an open door linked to another module: only keyboard drive
 * stops there. A walk (scripted ActionMoveToLocation,
 * click-to-move) carries straight on and just reports the door, which is how
 * Peragus' 103per opening lets the player run out of the lift as it closes.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const crossingMock = jest.fn();

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    PartyManager: { party: [] },
    module: undefined,
    GameObjectManager: { GetObjectById: (): any => undefined },
  } as any,
}));

// A free step: the solver moves the whole way.
jest.mock("@engine/movement/collideAndSlide", () => ({
  solveCollideAndSlide: (origin: Vector3, desired: Vector3) => ({
    position: origin.clone().add(desired),
    moved: Math.hypot(desired.x, desired.y),
    unobstructed: true,
  }),
}));

jest.mock("@engine/combat/attackRange", () => ({
  getPathPersonalSpace: () => 0.35,
  getCreaturePersonalSpace: () => 0.4,
}));

jest.mock("@engine/pathfinding/creatureCapsuleClear", () => ({
  isCreatureCapsuleClear: () => ({ clear: true }),
}));

jest.mock("@engine/pathfinding/friendlyNudge", () => ({
  nudgeFriendlyCreatures: () => true,
}));

jest.mock("@engine/movement/areaMovementQueries", () => {
  const actual = jest.requireActual("@engine/movement/areaMovementQueries") as Record<string, unknown>;
  return {
    ...actual,
    queryDoorCrossing: (...args: unknown[]) => crossingMock(...args),
    testCreatureMovement: (): any => ({ clear: true }),
    findWalkableAttachmentAt: (): any => undefined,
    findGround: (): any => undefined,
  };
});

import { resolveDriveStep } from "@engine/movement/drivePolicy";
import { MovementHitKind, MovementStatus } from "@engine/movement/types";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";

const liftDoor = { id: 7, tag: "TO102PER" };

function makeCreature(){
  const area = { creatures: [], walkEdges: [], doors: [] } as unknown as Area;
  return {
    id: 1,
    area,
    position: new Vector3(0, 0, 0),
    movementSpeed: 1,
    locomotionScale: 1,
    getWalkSpeed: () => 1.7,
    getRunSpeed: () => 5.4,
  } as unknown as Creature;
}

describe("resolveDriveStep crossing an open linked door", () => {
  beforeEach(() => {
    crossingMock.mockReset();
    crossingMock.mockReturnValue({ door: liftDoor, linkedOpen: true });
  });

  it("stops a drive step at the door and signals it", () => {
    const r = resolveDriveStep(makeCreature(), new Vector3(3, 0, 0), true, 1 / 30);
    expect(r.status).toBe(MovementStatus.Blocked);
    expect(r.actualDistance).toBe(0);
    expect(r.blockAfterDoorSignal).toBe(true);
    expect(r.crossedTransition).toBe(liftDoor);
    expect(r.hit?.kind).toBe(MovementHitKind.Door);
  });

  it("lets a walk step through, reporting the door without stopping", () => {
    const r = resolveDriveStep(makeCreature(), new Vector3(3, 0, 0), true, 1 / 30, undefined, false);
    expect(r.status).toBe(MovementStatus.Moving);
    expect(r.actualDistance).toBeGreaterThan(0);
    expect(r.finalPosition.x).toBeGreaterThan(0);
    expect(r.blockAfterDoorSignal).toBeFalsy();
    expect(r.crossedTransition).toBe(liftDoor);
    expect(r.hit).toBeUndefined();
  });

  it("reports nothing for a walk that crosses no linked open door", () => {
    crossingMock.mockReturnValue({ door: liftDoor, linkedOpen: false });
    const r = resolveDriveStep(makeCreature(), new Vector3(3, 0, 0), true, 1 / 30, undefined, false);
    expect(r.status).toBe(MovementStatus.Moving);
    expect(r.crossedTransition).toBeUndefined();
  });
});
