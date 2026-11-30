/**
 * @jest-environment node
 *
 * Items the party acquires are flagged new (the stack they merge into too);
 * items merely returned to the inventory (unequip, store, load) are not.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

class FakeItem {
  newItem = 0;
  stack = 1;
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
