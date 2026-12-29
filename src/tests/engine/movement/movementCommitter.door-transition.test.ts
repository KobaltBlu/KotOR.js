/**
 * Door transition commit: linked open door cross warps without XY move.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Vector3 } from "@math";

const transitNPCMock = jest.fn();
const addEventMock = jest.fn();

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    PartyManager: { party: [] as unknown[] },
    module: {
      addEvent: (...args: unknown[]) => addEventMock(...args),
      timeManager: { pauseDay: 0, pauseTime: 0 },
    },
    GameEventFactory: {
      EventSignalEvent: class {
        eventType = 0;
        setCaller() {}
        setObject() {}
        setDay() {}
        setTime() {}
      },
    },
  },
}));

jest.mock("@engine/module/guards/isCreature", () => ({
  isCreature: () => true,
}));

jest.mock("@engine/module/guards/isDoor", () => ({
  isDoor: (o: unknown) =>
    !!(o as { transitNPC?: unknown })?.transitNPC,
}));

jest.mock("@engine/movement/instrumentation", () => ({
  assertSingleCommit: jest.fn(),
  recordMovementWrite: jest.fn(),
}));

jest.mock("@engine/movement/creatureMovementState", () => ({
  ensureMovementState: (): any => ({
    blockingObject: undefined,
    lastBlockingObject: undefined,
    collisionTime: 0,
    authority: 0,
    lastCommitFrame: -1,
    lastCommitSource: undefined,
    actualVelocity: new Vector3(),
  }),
  getMovementFrameId: () => 1,
}));

import { commitMovement } from "@engine/movement/movementCommitter";
import {
  MovementHitKind,
  MovementSource,
  MovementStatus,
} from "@engine/movement/types";
import type { Creature } from "@engine/module/creature/Creature";
import type { Door } from "@engine/module/door/Door";

describe("commitMovement door transition", () => {
  beforeEach(() => {
    transitNPCMock.mockReset();
    addEventMock.mockReset();
  });

  it("calls transitNPC and does not move XY on linked open door cross", () => {
    const door = {
      id: 42,
      getLinkedToModule: () => "m02aa",
      isPassable: () => true,
      transitNPC: transitNPCMock,
    } as unknown as Door;

    const creature = {
      id: 1,
      position: new Vector3(10, 20, 0),
      speed: 1,
      force: 1,
      blockingTimer: 0,
      collisionTimer: 0,
      area: { creatures: [] },
    } as unknown as Creature;

    commitMovement(creature, {
      source: MovementSource.PlayerControl,
      status: MovementStatus.Blocked,
      origin: creature.position.clone(),
      finalPosition: new Vector3(11, 20, 0),
      acceptedDisplacement: new Vector3(),
      actualDistance: 0,
      blockAfterDoorSignal: true,
      crossedTransition: door,
      hit: { kind: MovementHitKind.Door, object: door },
      incrementBlockingTimer: true,
    });

    expect(transitNPCMock).toHaveBeenCalledWith(creature);
    expect(creature.position.x).toBeCloseTo(10);
    expect(creature.position.y).toBeCloseTo(20);
    expect(creature.speed).toBe(0);
    // The OnClick script is only for doors that lead nowhere else.
    expect(addEventMock).not.toHaveBeenCalled();
  });

  it("lets a walk carry on through a linked open door and only signals it", () => {
    const door = {
      id: 44,
      getLinkedToModule: () => "102per",
      isPassable: () => true,
      transitNPC: transitNPCMock,
    } as unknown as Door;

    const creature = {
      id: 1,
      position: new Vector3(-96.1, -13.6, 0),
      speed: 0,
      force: 0,
      blockingTimer: 0,
      collisionTimer: 0,
      area: { creatures: [] },
    } as unknown as Creature;

    commitMovement(creature, {
      source: MovementSource.Walk,
      status: MovementStatus.Moving,
      origin: creature.position.clone(),
      finalPosition: new Vector3(-95.6, -13.3, 0),
      acceptedDisplacement: new Vector3(0.5, 0.3, 0),
      actualDistance: Math.hypot(0.5, 0.3),
      crossedTransition: door,
    }, { delta: 0.1 });

    expect(transitNPCMock).toHaveBeenCalledWith(creature);
    expect(creature.position.x).toBeCloseTo(-95.6);
    expect(creature.position.y).toBeCloseTo(-13.3);
    expect(creature.speed).toBeGreaterThan(0);
  });

  it("does not transit when door has no linked module", () => {
    const door = {
      id: 43,
      getLinkedToModule: () => "",
      isPassable: () => true,
      transitNPC: transitNPCMock,
    } as unknown as Door;

    const creature = {
      id: 1,
      position: new Vector3(0, 0, 0),
      speed: 0,
      force: 0,
      blockingTimer: 0,
      area: { creatures: [] },
    } as unknown as Creature;

    commitMovement(creature, {
      source: MovementSource.Drive,
      status: MovementStatus.Blocked,
      origin: creature.position.clone(),
      finalPosition: creature.position.clone(),
      acceptedDisplacement: new Vector3(),
      actualDistance: 0,
      blockAfterDoorSignal: true,
      crossedTransition: door,
    });

    expect(transitNPCMock).not.toHaveBeenCalled();
    expect(addEventMock).toHaveBeenCalled();
  });
});

describe("commitMovement through a bashed linked door", () => {
  beforeEach(() => transitNPCMock.mockReset());

  it("signals the transition for a destroyed door, which is passable but not open", () => {
    const door = {
      id: 45,
      getLinkedToModule: () => "lev_m40ad",
      isOpen: () => false,
      isPassable: () => true,
      transitNPC: transitNPCMock,
    } as unknown as Door;

    const creature = {
      id: 1,
      position: new Vector3(123, 75, 0),
      speed: 0,
      force: 0,
      blockingTimer: 0,
      collisionTimer: 0,
      area: { creatures: [] },
    } as unknown as Creature;

    commitMovement(creature, {
      source: MovementSource.Walk,
      status: MovementStatus.Moving,
      origin: creature.position.clone(),
      finalPosition: new Vector3(123, 75.5, 0),
      acceptedDisplacement: new Vector3(0, 0.5, 0),
      actualDistance: 0.5,
      crossedTransition: door,
    }, { delta: 0.1 });

    expect(transitNPCMock).toHaveBeenCalledWith(creature);
  });
});
