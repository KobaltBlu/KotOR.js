/**
 * @jest-environment node
 *
 * GetIsDoorActionPossible / GetIsPlaceableObjectActionPossible as both games
 * answer them. A locked plot door (Peragus' lift door, TO102PER) cannot be
 * bashed, so a blocked party member's OnBlocked AI leaves it alone.
 */
import { describe, expect, it } from "@jest/globals";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { ModuleDoorOpenState } from "@core/enums/module/ModuleDoorOpenState";
import { ModulePlaceableState } from "@core/enums/module/ModulePlaceableState";
import {
  isObjectActionPossible,
  OBJECT_ACTION_BASH,
  OBJECT_ACTION_IGNORE,
  OBJECT_ACTION_KNOCK,
  OBJECT_ACTION_OPEN,
  OBJECT_ACTION_UNLOCK,
} from "@engine/nwscript/objectActionPossible";
import { GameState } from "@engine/runtime/GameState";

(GameState as any).TalentSpell = class { constructor(public id: number){} };

function creature(security = 0, forcePoints = false, classes = [{}]): any {
  return {
    objectType: GameObjectType.Creature,
    getSkillRank: () => security,
    classes,
    getHasSpell: () => false,
    hasForcePointsFor: (spell: any) => forcePoints && spell.id === 0x5d,
  };
}

function door(props: any = {}): any {
  return {
    objectType: GameObjectType.Door,
    static: false, plot: false, locked: false, keyRequired: false,
    openLockDC: 0, openState: ModuleDoorOpenState.CLOSED,
    ...props,
  };
}

function placeable(props: any = {}): any {
  return {
    objectType: GameObjectType.Placeable,
    static: false, plot: false, locked: false, keyRequired: false,
    openLockDC: 0, state: ModulePlaceableState.CLOSED,
    ...props,
  };
}

describe("isObjectActionPossible", () => {
  it("does not let anyone bash a locked plot door", () => {
    const liftDoor = door({ plot: true, locked: true, openLockDC: 28 });
    expect(isObjectActionPossible(creature(), liftDoor, OBJECT_ACTION_BASH, true)).toBe(false);
    expect(isObjectActionPossible(creature(), liftDoor, OBJECT_ACTION_OPEN, true)).toBe(false);
  });

  it("allows bashing any non-plot door, locked or not", () => {
    expect(isObjectActionPossible(creature(), door({ locked: true }), OBJECT_ACTION_BASH, true)).toBe(true);
    expect(isObjectActionPossible(creature(), door(), OBJECT_ACTION_BASH, true)).toBe(true);
  });

  it("opens only a closed, unlocked door", () => {
    expect(isObjectActionPossible(creature(), door(), OBJECT_ACTION_OPEN, true)).toBe(true);
    expect(isObjectActionPossible(creature(), door({ locked: true }), OBJECT_ACTION_OPEN, true)).toBe(false);
    expect(isObjectActionPossible(creature(), door({ openState: ModuleDoorOpenState.OPEN1 }), OBJECT_ACTION_OPEN, true)).toBe(false);
  });

  it("unlocks with Security rank + 20 reaching the DC, never with a key needed", () => {
    expect(isObjectActionPossible(creature(0), door({ locked: true, openLockDC: 10 }), OBJECT_ACTION_UNLOCK, true)).toBe(false);
    expect(isObjectActionPossible(creature(8), door({ locked: true, openLockDC: 28 }), OBJECT_ACTION_UNLOCK, true)).toBe(true);
    expect(isObjectActionPossible(creature(7), door({ locked: true, openLockDC: 28 }), OBJECT_ACTION_UNLOCK, true)).toBe(false);
    expect(isObjectActionPossible(creature(20), door({ locked: true, keyRequired: true }), OBJECT_ACTION_UNLOCK, true)).toBe(false);
    expect(isObjectActionPossible(creature(20), door(), OBJECT_ACTION_UNLOCK, true)).toBe(false);
  });

  it("allows ignore always, and knock on a non-plot keyless door for anyone with a class and the Force points", () => {
    expect(isObjectActionPossible(creature(), door({ plot: true }), OBJECT_ACTION_IGNORE, true)).toBe(true);
    expect(isObjectActionPossible(creature(0, true), door({ locked: true }), OBJECT_ACTION_KNOCK, true)).toBe(true);
    expect(isObjectActionPossible(creature(0, false), door({ locked: true }), OBJECT_ACTION_KNOCK, true)).toBe(false);
    expect(isObjectActionPossible(creature(0, true, []), door({ locked: true }), OBJECT_ACTION_KNOCK, true)).toBe(false);
    expect(isObjectActionPossible(creature(0, true), door({ plot: true }), OBJECT_ACTION_KNOCK, true)).toBe(false);
  });

  it("refuses static objects, non-creature callers, and the wrong object type", () => {
    expect(isObjectActionPossible(creature(), door({ static: true }), OBJECT_ACTION_BASH, true)).toBe(false);
    expect(isObjectActionPossible(door(), door(), OBJECT_ACTION_BASH, true)).toBe(false);
    expect(isObjectActionPossible(creature(), placeable(), OBJECT_ACTION_BASH, true)).toBe(false);
    expect(isObjectActionPossible(creature(), door(), OBJECT_ACTION_BASH, false)).toBe(false);
  });

  it("answers placeables the same way", () => {
    expect(isObjectActionPossible(creature(), placeable({ plot: true, locked: true }), OBJECT_ACTION_BASH, false)).toBe(false);
    expect(isObjectActionPossible(creature(), placeable({ locked: true }), OBJECT_ACTION_BASH, false)).toBe(true);
    expect(isObjectActionPossible(creature(), placeable(), OBJECT_ACTION_OPEN, false)).toBe(true);
    expect(isObjectActionPossible(creature(), placeable({ state: ModulePlaceableState.OPEN }), OBJECT_ACTION_OPEN, false)).toBe(false);
  });
});
