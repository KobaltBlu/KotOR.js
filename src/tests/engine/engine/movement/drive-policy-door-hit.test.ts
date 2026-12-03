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
    PartyManager: { party: [] },
    module: undefined,
    GameObjectManager: { GetObjectById: (id: number) => objects.get(id) },
  },
}));

jest.mock("@engine/combat/attack-range", () => ({
  getPathPersonalSpace: () => 0.35,
  getCreaturePersonalSpace: () => 0.4,
}));

jest.mock("@engine/pathfinding/creature-capsule-clear", () => ({
  isCreatureCapsuleClear: () => ({ clear: true }),
}));

jest.mock("@engine/pathfinding/nudge-friendlies", () => ({
  nudgeFriendlyCreatures: () => true,
}));

jest.mock("@engine/pathfinding/drive-step-clear", () => ({
  probeDriveStepClear: (...args: unknown[]) => probeMock(...args),
  getDriveProbeCount: () => 0,
  resetDriveProbeCount: () => undefined,
}));

import { resolveDriveStep } from "@engine/movement/drive-policy";
import { MovementHitKind, MovementStatus } from "@engine/movement/types";
import type { Area } from "@engine/module/Area";
import type { Creature } from "@engine/module/Creature";

const DOOR_ID = 388;
const PLACEABLE_ID = 77;
const door = { id: DOOR_ID, objectType: GameObjectType.GameObject | GameObjectType.Door };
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
