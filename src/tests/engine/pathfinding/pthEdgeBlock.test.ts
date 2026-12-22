/**
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    GameObjectManager: { GetObjectById: (): undefined => undefined },
  },
}));

import { isPthEdgeBlockedByObject } from "@engine/pathfinding/pthEdgeBlock";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import type { Door } from "@engine/module/door/Door";
import type { Placeable } from "@engine/module/Placeable";
import type { GameObject } from "@engine/module/game-object/GameObject";

function makeDoor(staticFlag: boolean, id = 1, locked = false, open = false): Door {
  return {
    id,
    objectType: GameObjectType.Door,
    static: staticFlag,
    locked,
    isOpen: () => open,
  } as unknown as Door;
}

function makePlaceable(id = 2): Placeable {
  return {
    id,
    objectType: GameObjectType.Placeable,
  } as unknown as Placeable;
}

describe("isPthEdgeBlockedByObject (GenerateSuccessors)", () => {
  it("allows edge when blocker is a non-static (openable) door", () => {
    expect(isPthEdgeBlockedByObject(makeDoor(false))).toBe(false);
  });

  it("rejects edge when blocker is a static door", () => {
    expect(isPthEdgeBlockedByObject(makeDoor(true))).toBe(true);
  });

  it("rejects edge when blocker is a closed locked door", () => {
    expect(isPthEdgeBlockedByObject(makeDoor(false, 1, true))).toBe(true);
  });

  it("allows edge through a locked door that stands open", () => {
    expect(isPthEdgeBlockedByObject(makeDoor(false, 1, true, true))).toBe(false);
  });

  it("allows edge through a locked door that was cut or bashed through", () => {
    const door = { ...makeDoor(false, 1, true), isPassable: () => true } as unknown as Door;
    expect(isPthEdgeBlockedByObject(door)).toBe(false);
  });

  it("rejects edge when blocker is a placeable", () => {
    expect(isPthEdgeBlockedByObject(makePlaceable())).toBe(true);
  });

  it("allows edge when blocker is missing or non-door/placeable", () => {
    expect(isPthEdgeBlockedByObject(undefined)).toBe(false);
    expect(isPthEdgeBlockedByObject(null)).toBe(false);
    const creature = {
      id: 3,
      objectType: GameObjectType.Creature,
    } as unknown as GameObject;
    expect(isPthEdgeBlockedByObject(creature)).toBe(false);
  });
});
