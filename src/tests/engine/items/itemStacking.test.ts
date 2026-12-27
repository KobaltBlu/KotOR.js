/**
 * Items share a stack only when they are alike in every way that matters, a
 * stack stops at its base item's limit, and an item split off a stack keeps
 * the state the stack was in.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import '@engine/module';
import { GameState } from '@engine/runtime/GameState';
import { Item } from '@engine/module/Item';
import { GameObject } from '@engine/module/game-object/GameObject';
import { InventoryManager } from '@engine/managers/InventoryManager';
import { isSameItem, stackOnto } from '@engine/items/itemStacking';
import { ItemProperty } from '@engine/items/ItemProperty';
import { GFFObject } from '@core/resource/GFFObject';

const property = (item: Item, fields: Record<string, number> = {}): ItemProperty => {
  return Object.assign(Object.create(ItemProperty.prototype) as ItemProperty, {
    item, propertyName: 1, subType: -1, costTable: 2, costValue: 1, param1: -1, param1Value: -1,
    usesPerDay: -1, upgradeType: -1, useable: 1, ...fields,
  });
};

const make = (fields: Record<string, any> = {}, props: Record<string, number>[] = []): Item => {
  const item = new Item(new GFFObject());
  Object.assign(item, {
    loaded: true, tag: 'g_i_test', baseItemId: 20, baseItem: { stacking: 99 }, stackSize: 1,
    charges: 5, maxCharges: 5, modelVariation: 1, plot: false, stolen: 0, infinite: 0, ...fields,
  });
  item.properties = props.map((p) => property(item, p));
  return item;
};

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  InventoryManager.inventory = [];
  const G = GameState as any;
  G.Module = { Area: { Item } };
  G.TwoDAManager = { datatables: new Map() };
  G.SWRuleSet = { itemPropsDef: [], costTables: [], weaponSounds: [] };
  G.InventoryManager = InventoryManager;
  G.UINotificationManager = { EnableUINotificationIconType: () => {} };
  G.PartyManager = { Player: {}, party: [] };
});

describe('isSameItem', () => {
  it('matches two alike items', () => {
    expect(isSameItem(make({}, [{}]), make({}, [{}]))).toBe(true);
  });

  it.each([
    ['tag', { tag: 'other' }], ['base item', { baseItemId: 21 }], ['charges', { charges: 4 }],
    ['upgrades', { upgrades: 2 }], ['plot', { plot: true }], ['stolen', { stolen: 1 }],
    ['model', { modelVariation: 2 }], ['texture', { textureVariation: 3 }],
  ])('tells items apart by %s', (_what, fields) => {
    expect(isSameItem(make(), make(fields))).toBe(false);
  });

  it('tells items apart by their properties', () => {
    expect(isSameItem(make({}, [{}]), make())).toBe(false);
    expect(isSameItem(make({}, [{}]), make({}, [{ costValue: 2 }]))).toBe(false);
  });

  it('compares activated and passive properties separately, whatever order they are mixed in', () => {
    const cast = { propertyName: 10 };
    expect(isSameItem(make({}, [cast, {}]), make({}, [{}, cast]))).toBe(true);
  });
});

describe('stackOnto', () => {
  it('fills a stack to its limit and leaves the rest on the item', () => {
    const held = make({ stackSize: 98 });
    const item = make({ stackSize: 3 });
    expect(stackOnto([held], item)).toBeUndefined();
    expect([held.getStackSize(), item.getStackSize()]).toEqual([99, 2]);
  });

  it('looks past a different item with the same tag', () => {
    const used = make({ charges: 1 });
    const fresh = make();
    expect(stackOnto([used, fresh], make())).toBe(fresh);
    expect([used.getStackSize(), fresh.getStackSize()]).toEqual([1, 2]);
  });
});

describe('party inventory', () => {
  it('keeps a second stack once the first is full', () => {
    InventoryManager.addItem(make({ stackSize: 99 }));
    InventoryManager.addItem(make({ stackSize: 2 }));
    expect(InventoryManager.inventory.map((i) => i.getStackSize())).toEqual([99, 2]);
  });

  it('is kept in order of base item, then name', () => {
    const named = (baseItemId: number, name: string) =>
      make({ baseItemId, tag: name, localizedName: { getValue: () => name, getRESREF: () => -1 } });
    for(const item of [named(20, 'Vibrosword'), named(4, 'Rifle'), named(20, 'Baton'), named(20, 'baton'), named(4, 'Carbine')]){
      InventoryManager.addItem(item);
    }
    expect(InventoryManager.inventory.map((i) => i.tag)).toEqual(['Carbine', 'Rifle', 'Baton', 'Vibrosword', 'baton']);
  });

  it('lets go of what others could not drop', () => {
    const item = make({ dropable: 0, pickpocketable: 0 });
    InventoryManager.addItem(item);
    expect([item.dropable, item.pickpocketable]).toEqual([1, 1]);
    const kept = make({ dropable: 0, pickpocketable: 0 });
    new GameObject().addItem(kept);
    expect([kept.dropable, kept.pickpocketable]).toEqual([0, 0]);
  });

  it('takes nothing whose template is missing', () => {
    const missing = make({ loaded: false, equippedRes: 'g_i_nothere' });
    jest.spyOn(missing, 'load').mockReturnValue(false);
    expect(InventoryManager.addItem(missing)).toBeUndefined();
    expect(InventoryManager.inventory).toEqual([]);
  });

  it('gives back the item itself when none is left, and the split part otherwise', () => {
    const item = make({ stackSize: 5, charges: 2 });
    InventoryManager.addItem(item);
    const part = InventoryManager.removeItem(item, 2);
    expect(part).not.toBe(item);
    expect([part.getStackSize(), part.charges, item.getStackSize()]).toEqual([2, 2, 3]);
    expect(InventoryManager.removeItem(item, 3)).toBe(item);
    expect(InventoryManager.inventory).toEqual([]);
  });
});

describe('other inventories', () => {
  it('takes the item asked for, not the first with its tag', () => {
    const owner = new GameObject();
    const used = make({ charges: 1 });
    const fresh = make();
    owner.addItem(used);
    owner.addItem(fresh);
    expect(owner.inventory).toEqual([fresh, used]);
    expect(owner.removeItem(fresh)).toBe(fresh);
    expect(owner.inventory).toEqual([used]);
  });

  it("takes a party member's last one out of the bag the party shares", () => {
    const member = new GameObject();
    member.getInventory = () => InventoryManager.inventory;
    const spike = make();
    const medpac = make({ tag: 'g_i_medeqpmnt01' });
    InventoryManager.inventory = [spike, medpac];
    expect(member.removeItem(spike, 1)).toBe(spike);
    expect(InventoryManager.inventory).toEqual([medpac]);
  });
});

describe('Item.split', () => {
  it('keeps charges, upgrades and used-up properties', () => {
    const stack = make({ stackSize: 3, charges: 2, upgrades: 4, upgradeSlot1: 7 }, [{ useable: 0, costValue: 9 }]);
    const part = stack.split(2);
    expect([stack.getStackSize(), part.getStackSize()]).toEqual([1, 2]);
    expect([part.charges, part.upgrades, part.upgradeSlot1]).toEqual([2, 4, 7]);
    expect([part.properties[0].useable, part.properties[0].costValue]).toEqual([0, 9]);
    part.properties[0].useable = 1;
    expect(stack.properties[0].useable).toBe(0);
  });

  it('leaves plot, stolen and new behind', () => {
    const part = make({ stackSize: 2, plot: true, stolen: 1, newItem: 1, dropable: 0 }).split(1);
    expect([!!part.plot, !!part.stolen, !!part.newItem, !!part.dropable]).toEqual([false, false, false, true]);
  });
});
