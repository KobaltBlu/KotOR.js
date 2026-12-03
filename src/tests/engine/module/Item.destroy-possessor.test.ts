/**
 * DestroyObject on an item takes it away from whatever held it: TSL 001EBO's
 * a_parts_spikes destroys the last computer spike after a slice, which must
 * leave the party inventory.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { Item } from '@engine/module/Item';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';

const G = GameState as any;
const savedInventoryManager = G.InventoryManager;

afterEach(() => {
  G.InventoryManager = savedInventoryManager;
  jest.restoreAllMocks();
});

function makeItem(fields: Record<string, any> = {}): Item {
  return Object.assign(Object.create(Item.prototype), { tag: 'k_computer_spike', ...fields });
}

describe('Item.removeFromPossessor', () => {
  it('leaves the party inventory', () => {
    const item = makeItem();
    const other = makeItem({ tag: 'k_repair_part' });
    G.InventoryManager = { inventory: [other, item] };
    item.removeFromPossessor();
    expect(G.InventoryManager.inventory).toEqual([other]);
  });

  it("leaves its holder's inventory", () => {
    const holder: any = { inventory: [] as Item[] };
    const item = makeItem({ possessor: holder });
    holder.inventory.push(item);
    G.InventoryManager = { inventory: [] };
    item.removeFromPossessor();
    expect(holder.inventory).toEqual([]);
    expect(item.possessor).toBeUndefined();
  });

  it('is unequipped from the slot it was in', () => {
    const holder: any = { inventory: [], equipment: { RIGHTHAND: undefined, IMPLANT: undefined } };
    const item = makeItem({ possessor: holder });
    holder.equipment.IMPLANT = item;
    holder.unequipSlot = jest.fn((slot: number) => {
      if(slot === ModuleCreatureArmorSlot.IMPLANT) holder.equipment.IMPLANT = undefined;
    });
    G.InventoryManager = { inventory: [] };
    item.removeFromPossessor();
    expect(holder.unequipSlot).toHaveBeenCalledWith(ModuleCreatureArmorSlot.IMPLANT);
    expect(holder.equipment.IMPLANT).toBeUndefined();
  });

  it('an equipped item that is destroyed goes to no inventory', () => {
    const holder: any = { inventory: [], equipment: { ARMOR: undefined }, removeEffectsByCreator: jest.fn(), addItem: jest.fn() };
    const item = makeItem({ tag: 'd_armor_01', possessor: holder });
    holder.equipment.ARMOR = item;
    holder.unequipSlot = jest.fn(() => {
      holder.equipment.ARMOR = undefined;
      item.onUnEquip(holder);
    });
    const savedParty = G.PartyManager;
    G.PartyManager = { party: [holder] };
    G.InventoryManager = { inventory: [], addItem: jest.fn() };
    jest.spyOn(console, 'log').mockImplementation(() => {});
    try{
      item.removeFromPossessor();
    }finally{
      G.PartyManager = savedParty;
    }
    expect(G.InventoryManager.addItem).not.toHaveBeenCalled();
    expect(holder.addItem).not.toHaveBeenCalled();
    expect(holder.equipment.ARMOR).toBeUndefined();
    expect(item.removingFromPossessor).toBe(false);
  });

  it('destroy() removes the item before tearing it down', () => {
    const item = makeItem();
    G.InventoryManager = { inventory: [item] };
    const parent = Object.getPrototypeOf(Item.prototype);
    jest.spyOn(parent, 'destroy').mockImplementation(() => {
      expect(G.InventoryManager.inventory).toEqual([]);
    });
    item.destroy();
    expect(parent.destroy).toHaveBeenCalledTimes(1);
  });
});
