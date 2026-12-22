/**
 * OnInventoryDisturbed fires once per item that enters or leaves a placeable,
 * with the disturbance type, the item and the object that moved it.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { ScriptHook } from "@core/enums/module/ScriptHook";
import { InventoryDisturbType } from "@core/enums/nwscript/InventoryDisturbType";
import { Placeable } from "@engine/module/Placeable";

describe("Placeable.signalInventoryDisturbed", () => {
  it("runs OnInvDisturbed with the item, type and disturber", () => {
    const seen: any[] = [];
    const script: any = { run: jest.fn((caller: any) => seen.push([caller.lastInventoryDisturbType, caller.lastInventoryDisturbItem, script.lastDisturbed])) };
    const pile: any = Object.create(Placeable.prototype);
    pile.scripts = { [ScriptHook.PlaceableOnInvDisturbed]: script };
    const odor = { tag: "tar05_synthodor" };
    const pc = { tag: "pc" };
    pile.signalInventoryDisturbed(InventoryDisturbType.ADDED, odor, pc);
    expect(seen).toEqual([[InventoryDisturbType.ADDED, odor, pc]]);
    expect(script.run).toHaveBeenCalledWith(pile);
  });

  it("still records the disturbance when there is no script", () => {
    const box: any = Object.create(Placeable.prototype);
    box.scripts = {};
    const item = { tag: "g_w_fraggren01" };
    box.signalInventoryDisturbed(InventoryDisturbType.REMOVED, item, undefined);
    expect(box.lastInventoryDisturbType).toBe(InventoryDisturbType.REMOVED);
    expect(box.lastInventoryDisturbItem).toBe(item);
  });
});

describe("Placeable.retrieveInventory", () => {
  it("signals REMOVED once per looted item, from the party leader", () => {
    const { GameState } = require("@engine/runtime/GameState");
    const leader = { tag: "pc" };
    const prevIM = GameState.InventoryManager, prevPM = GameState.PartyManager;
    GameState.InventoryManager = { acquireItems: (items: any[]) => { items.length = 0; } };
    GameState.PartyManager = { party: [leader] };
    try {
      const calls: any[] = [];
      const box: any = Object.create(Placeable.prototype);
      box.scripts = {};
      box.inventory = [{ tag: "a" }, { tag: "b" }];
      box.signalInventoryDisturbed = (type: number, item: any, who: any) => calls.push([type, item.tag, who]);
      box.retrieveInventory();
      expect(calls).toEqual([
        [InventoryDisturbType.REMOVED, "a", leader],
        [InventoryDisturbType.REMOVED, "b", leader],
      ]);
    } finally {
      GameState.InventoryManager = prevIM;
      GameState.PartyManager = prevPM;
    }
  });
});

describe("container screen give", () => {
  // The container menu needs the GUI stack; check the give path signals the placeable.
  const fs = require("fs") as typeof import("fs");
  const { srcPath } = require("@/tests/helpers/paths");
  it("giveItem signals ADDED on the placeable with the stack it holds", () => {
    const src: string = fs.readFileSync(srcPath("engine", "games", "kotor", "menu", "MenuContainer.ts"), "utf8");
    const body = src.match(/\n {2}giveItem\(item: Item\)\{[\s\S]*?\n {2}\}/)?.[0] ?? "";
    // The disturbed item is the stack the container now holds (a donation can
    // merge into one already there), so a script that destroys it takes it
    // out of the container.
    expect(body).toMatch(/const stored = this\.container\.addItem\(donated\) \|\| donated;/);
    expect(body).toMatch(/signalInventoryDisturbed\(InventoryDisturbType\.ADDED, stored, /);
  });
});
