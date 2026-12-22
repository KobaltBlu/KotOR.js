/**
 * A walk step stopped by a door's walkmesh reports the door as the hit, so the
 * walker records it as its blocker (GetBlockingDoor) and runs OnBlocked.
 * Other static blocks (placeables) report no hit, as before.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";
import { GameObjectType } from "@core/enums/module/GameObjectType";

const probeMock = jest.fn();
const objects = new Map<number, any>();

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    PartyManager: { party: [] as any[] },
    module: undefined as any,
    GameObjectManager: { GetObjectById: (id: number) => objects.get(id) },
  },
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

jest.mock("@engine/pathfinding/driveStepClear", () => ({
  probeDriveStepClear: (...args: unknown[]) => probeMock(...args),
  getDriveProbeCount: () => 0,
  resetDriveProbeCount: (): undefined => undefined,
}));

import { resolveDriveStep, tickCreatureDrive } from "@engine/movement/drivePolicy";
import { MovementHitKind, MovementSource, MovementStatus } from "@engine/movement/types";
import type { Area } from "@engine/module/area/Area";
import type { Creature } from "@engine/module/creature/Creature";

const DOOR_ID = 388;
const PLACEABLE_ID = 77;
const door = { id: DOOR_ID, objectType: GameObjectType.GameObject | GameObjectType.Door };
const LINKED_DOOR_ID = 389;
const transitNPC = jest.fn();
/** A closed door that leads to another module (e.g. a lift door). */
const linkedDoor = {
  id: LINKED_DOOR_ID,
  objectType: GameObjectType.GameObject | GameObjectType.Door,
  linkedToFlags: 1,
  getLinkedToModule: () => "102per",
  isOpen: () => false,
  isPassable: () => false,
  transitNPC,
};
const placeable = { id: PLACEABLE_ID, objectType: GameObjectType.GameObject | GameObjectType.Placeable };

function wallProbe(blockingObjectId: number){
  return (_area: unknown, _from: Vector3, to: Vector3) => ({
    clear: false,
    clearT: 0,
    clearPoint: to.clone(),
    code: -2,
    normal: new Vector3(-1, 0, 0),
    normalSynthetic: false,
    blockingObjectId,
  });
}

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

describe("resolveDriveStep blocked by a static object", () => {
  beforeEach(() => {
    probeMock.mockReset();
    objects.clear();
    objects.set(DOOR_ID, door);
    objects.set(PLACEABLE_ID, placeable);
    objects.set(LINKED_DOOR_ID, linkedDoor);
    transitNPC.mockReset();
  });

  it("reports a closed door as a door hit", () => {
    probeMock.mockImplementation(wallProbe(DOOR_ID) as never);
    const r = resolveDriveStep(makeCreature(), new Vector3(3, 0, 0), true, 1 / 30);
    expect(r.status).toBe(MovementStatus.Blocked);
    expect(r.hit?.kind).toBe(MovementHitKind.Door);
    expect(r.hit?.object).toBe(door);
  });

  it("reports no hit for a placeable", () => {
    probeMock.mockImplementation(wallProbe(PLACEABLE_ID) as never);
    const r = resolveDriveStep(makeCreature(), new Vector3(3, 0, 0), true, 1 / 30);
    expect(r.status).toBe(MovementStatus.Blocked);
    expect(r.hit).toBeUndefined();
  });
});

// Walks (NPC / scripted moves, force pushes) pass through an open linked door,
// but a closed door's walkmesh still stops them like any wall.
describe("a walk step against a closed door", () => {
  beforeEach(() => {
    probeMock.mockReset();
    objects.clear();
    objects.set(DOOR_ID, door);
    objects.set(LINKED_DOOR_ID, linkedDoor);
    transitNPC.mockReset();
  });

  it("is blocked by a closed door and reports it as the hit", () => {
    probeMock.mockImplementation(wallProbe(DOOR_ID) as never);
    const r = resolveDriveStep(makeCreature(), new Vector3(3, 0, 0), true, 1 / 30, undefined, false);
    expect(r.status).toBe(MovementStatus.Blocked);
    expect(r.actualDistance).toBe(0);
    expect(r.hit?.kind).toBe(MovementHitKind.Door);
    expect(r.hit?.object).toBe(door);
    expect(r.incrementBlockingTimer).toBe(true);
  });

  it("is blocked by a closed linked door without signalling its transition", () => {
    probeMock.mockImplementation(wallProbe(LINKED_DOOR_ID) as never);
    const r = resolveDriveStep(makeCreature(), new Vector3(3, 0, 0), true, 1 / 30, undefined, false);
    expect(r.status).toBe(MovementStatus.Blocked);
    expect(r.actualDistance).toBe(0);
    expect(r.hit?.object).toBe(linkedDoor);
    expect(r.crossedTransition).toBeUndefined();
    expect(r.blockAfterDoorSignal).toBeFalsy();
  });

  it("leaves an NPC walking into a closed linked door where it stood", () => {
    probeMock.mockImplementation(wallProbe(LINKED_DOOR_ID) as never);
    const npc = makeCreature() as any;
    npc.blockingTimer = 0;
    const r = tickCreatureDrive(npc, new Vector3(3, 0, 0), false, 1 / 30, undefined, MovementSource.Walk);
    expect(r).toBe(3);
    expect(npc.position.x).toBe(0);
    expect(npc.position.y).toBe(0);
    expect(npc.blockingTimer).toBe(1);
    expect(transitNPC).not.toHaveBeenCalled();
  });
});
