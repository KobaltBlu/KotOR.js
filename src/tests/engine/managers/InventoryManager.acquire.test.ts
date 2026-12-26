/**
 * @jest-environment node
 *
 * Items the party acquires are flagged new (the stack they merge into too);
 * items merely returned to the inventory (unequip, store, load) are not.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

class FakeItem {
  newItem = 0;
  stack = 1;
  baseItem = { stacking: 99 };
  constructor(public tag: string) {}
  initProperties() {}
  setInfinite() {}
  getBaseItemId() { return 1; }
  load() {}
  getTag() { return this.tag; }
  getStackSize() { return this.stack; }
  setStackSize(n: number) { this.stack = n; }
  setPossessor() {}
}

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    Module: { Area: { Item: FakeItem } },
    UINotificationManager: { EnableUINotificationIconType: () => {} },
    PartyManager: { Player: {} },
  },
}));
jest.mock("@engine/save/CurrentGame", () => ({ CurrentGame: {} }));
const notifyModuleItemAcquired = jest.fn();
jest.mock("@engine/actions/itemTransfer", () => ({
  notifyModuleItemAcquired: (...args: any[]) => notifyModuleItemAcquired(...args),
}));

import { InventoryManager } from "@engine/managers/InventoryManager";

describe("InventoryManager.acquireItem", () => {
  beforeEach(() => { InventoryManager.inventory = []; });

  it("flags an acquired item new", () => {
    const item = new FakeItem("g_w_shortswrd01");
    expect(InventoryManager.acquireItem(item as any)).toBe(item);
    expect(item.newItem).toBe(1);
  });

  it("flags the stack an acquired item merges into", () => {
    const owned = new FakeItem("g_i_medeqpmnt01");
    InventoryManager.addItem(owned as any);
    expect(owned.newItem).toBe(0);
    InventoryManager.acquireItem(new FakeItem("g_i_medeqpmnt01") as any);
    expect(owned.stack).toBe(2);
    expect(owned.newItem).toBe(1);
  });

  it("leaves items added back without acquiring them alone", () => {
    const item = new FakeItem("g_a_clothes01");
    InventoryManager.addItem(item as any);
    expect(item.newItem).toBe(0);
  });
});

describe("InventoryManager.acquireItems", () => {
  beforeEach(() => { InventoryManager.inventory = []; notifyModuleItemAcquired.mockClear(); });

  it("fires the module acquire script for each looted item, from the container", () => {
    const corpse = { tag: "tar04_sithcorpse" };
    const serum = new FakeItem("tar04_rakghoulserum");
    const medpac = new FakeItem("g_i_medeqpmnt01");
    InventoryManager.acquireItems([serum, medpac] as any, corpse as any);
    expect(notifyModuleItemAcquired.mock.calls.map(([item, from]: any) => [item.tag, from])).toEqual([
      ["g_i_medeqpmnt01", corpse],
      ["tar04_rakghoulserum", corpse],
    ]);
  });

  it("moves each looted stack once, keeping its size", () => {
    const spikes = Object.assign(new FakeItem("k_computer_spike"), { stack: 2 });
    const parts = Object.assign(new FakeItem("k_repair_part"), { stack: 3 });
    const loot = [spikes, parts];
    InventoryManager.acquireItems(loot as any);
    expect(loot).toEqual([]);
    expect(InventoryManager.inventory.map((i: any) => i.tag + 'x' + i.stack)).toEqual(['k_repair_partx3', 'k_computer_spikex2']);
  });

  it("adds a looted stack to the party's stack once", () => {
    const owned = Object.assign(new FakeItem("brokenitem"), { stack: 1 });
    InventoryManager.addItem(owned as any);
    InventoryManager.acquireItems([Object.assign(new FakeItem("brokenitem"), { stack: 2 })] as any);
    expect(owned.stack).toBe(3);
  });
});

describe("container loot wiring", () => {
  // Placeable/Creature have window-dependent import graphs; check they loot via acquireItems.
  const fs = require("fs") as typeof import("fs");
  const { srcPath } = require("@/tests/helpers/paths");
  it.each(["Placeable.ts", "creature/Creature.ts"])("%s retrieveInventory loots via acquireItems as the source", (file) => {
    const src: string = fs.readFileSync(srcPath("engine", "module", file), "utf8");
    const body = src.match(/\n {2}retrieveInventory\(\)\{[\s\S]*?\n {2}\}/)?.[0] ?? "";
    expect(body).toMatch(/InventoryManager\.acquireItems\(this\.inventory, this\)/);
    expect(body).not.toMatch(/for\(let i = 0; i < stackSize/);
  });
});

describe("crafting materials", () => {
  const { GameState } = require("@engine/runtime/GameState");
  const { GameEngineType } = require("@core/enums/engine/GameEngineType");
  const { BaseItemType } = require("@core/enums/combat/BaseItemType");
  const AddStrRef = jest.fn();
  const material = (base: number, stack: number) =>
    Object.assign(new FakeItem("material"), { stack, getBaseItemId: () => base });

  beforeEach(() => {
    InventoryManager.inventory = [];
    AddStrRef.mockClear();
    GameState.GameKey = GameEngineType.TSL;
    GameState.FeedbackMessageManager = { AddStrRef };
    GameState.PartyManager.ChemicalCount = 31;
    GameState.PartyManager.ComponentCount = 97;
  });
  afterEach(() => {
    delete GameState.GameKey;
    delete GameState.FeedbackMessageManager;
  });

  it("TSL adds looted chemicals and components to the party's counts, not its items", () => {
    InventoryManager.acquireItems([material(BaseItemType.TSL_CHEMICALS, 10), material(BaseItemType.TSL_COMPONENTS, 2)] as any);
    expect(GameState.PartyManager.ChemicalCount).toBe(41);
    expect(GameState.PartyManager.ComponentCount).toBe(99);
    expect(InventoryManager.inventory).toEqual([]);
    expect(AddStrRef.mock.calls).toEqual(expect.arrayContaining([[128118, ["10"]], [128117, ["2"]]]));
    expect(AddStrRef).toHaveBeenCalledTimes(2);
  });

  it("counts one when only one of the stack is taken", () => {
    InventoryManager.addItem(material(BaseItemType.TSL_CHEMICALS, 10) as any, true);
    expect(GameState.PartyManager.ChemicalCount).toBe(32);
  });

  it("stops at the most the party can hold and says nothing once full", () => {
    GameState.PartyManager.ComponentCount = 999999998;
    InventoryManager.addItem(material(BaseItemType.TSL_COMPONENTS, 5) as any);
    expect(GameState.PartyManager.ComponentCount).toBe(999999999);
    expect(AddStrRef).toHaveBeenCalledWith(128117, ["1"]);
    AddStrRef.mockClear();
    InventoryManager.addItem(material(BaseItemType.TSL_COMPONENTS, 5) as any);
    expect(AddStrRef).not.toHaveBeenCalled();
  });

  it("K1 has no such counts and keeps the item", () => {
    GameState.GameKey = GameEngineType.KOTOR;
    InventoryManager.addItem(material(BaseItemType.TSL_CHEMICALS, 10) as any);
    expect(GameState.PartyManager.ChemicalCount).toBe(31);
    expect(InventoryManager.inventory).toHaveLength(1);
  });
});
