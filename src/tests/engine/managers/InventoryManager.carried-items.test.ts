/**
 * @jest-environment node
 *
 * A module change resets the object list, but the party's carried items are
 * the same objects. Like the PC's ItemList load, they come back under their
 * own ObjectIds so id-based item actions (medpac / grenade casts) find them.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/managers/PartyManager", () => ({
  PartyManager: { party: [] as any[], Player: undefined as any },
}));
jest.mock("@engine/render/FollowerCamera", () => ({ FollowerCamera: {} }));
jest.mock("@engine/managers/ResolutionManager", () => ({
  ResolutionManager: { addResolution: () => {} },
}));
jest.mock("@engine/pathfinding/visual-los", () => ({
  hasVisualLos: () => true,
}));
jest.mock("@engine/save/CurrentGame", () => ({ CurrentGame: {} }));
jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    CursorManager: { isClientCombatMode: () => false },
    module: undefined as any,
  },
}));

import { GameState } from "@engine/runtime/GameState";
import { GameObjectManager } from "@engine/managers/GameObjectManager";
import { InventoryManager } from "@engine/managers/InventoryManager";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { AILevel } from "@core/enums/module/AILevel";

function makeItem(id: number, tag: string): any {
  return {
    id,
    isPlayer: false,
    isPM: false,
    objectType: GameObjectType.Item,
    aiLevel: AILevel.INVALID,
    template: undefined,
    getTag: () => tag,
  };
}

describe("InventoryManager.registerCarriedItems", () => {
  beforeEach(() => {
    (GameState as any).GameObjectManager = GameObjectManager;
    GameObjectManager.Reset();
    InventoryManager.inventory = [];
  });

  it("puts carried items back under their own ids after a reset", () => {
    const medpac = makeItem(546, "g_i_medeqpmnt01");
    const grenade = makeItem(537, "g_w_sonicgren01");
    GameObjectManager.RegisterObject(medpac);
    GameObjectManager.RegisterObject(grenade);
    InventoryManager.inventory = [medpac, grenade];

    GameObjectManager.Reset();
    expect(GameObjectManager.GetObjectById(546)).toBeUndefined();

    InventoryManager.registerCarriedItems();
    expect(GameObjectManager.GetObjectById(546)).toBe(medpac);
    expect(GameObjectManager.GetObjectById(537)).toBe(grenade);
    expect(medpac.id).toBe(546);
    expect(GameObjectManager.GetObjectByTag("g_i_medeqpmnt01")).toBe(medpac);
  });

  it("reallocates a carried item whose id is already taken", () => {
    const medpac = makeItem(546, "g_i_medeqpmnt01");
    InventoryManager.inventory = [medpac];
    const other = makeItem(546, "other");
    GameObjectManager.RegisterObject(other);

    InventoryManager.registerCarriedItems();
    expect(medpac.id).not.toBe(546);
    expect(GameObjectManager.GetObjectById(medpac.id)).toBe(medpac);
    expect(GameObjectManager.GetObjectById(546)).toBe(other);
  });
});
