/**
 * A party member who comes in wearing armour they can't use.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockGameState: any = {};
let mockCanWear = false;
jest.mock('@engine/runtime/GameState', () => ({ GameState: mockGameState }));
jest.mock('@engine/menu/actionMenuUsable', () => ({ canCreatureEquipItem: () => mockCanWear }));
jest.mock('@engine/loaders', () => ({ ResourceLoader: { loadCachedResource: () => new Uint8Array(0) } }));
jest.mock('@core/resource/GFFObject', () => ({ GFFObject: class { tag = 'g_a_clothes01'; } }));

import { replaceUnwearableArmor } from '@engine/managers/partyClothes';

const plate = { tag: 'g_a_class9001' };
let held: any[];
let member: any;

beforeEach(() => {
  mockCanWear = false;
  held = [];
  mockGameState.InventoryManager = {
    inventory: held,
    addItem(item: any){ held.push(item); return item; },
    getItemByTag: (tag: string) => held.find((item) => item.tag === tag) ?? false,
  };
  member = {
    equipment: { ARMOR: plate }, inventory: [],
    unequipSlot(){ this.inventory.push(this.equipment.ARMOR); this.equipment.ARMOR = undefined; },
    async equipItem(_slot: number, item: any){ held.splice(held.indexOf(item), 1); this.equipment.ARMOR = item; },
  };
});

describe('armour a party member cannot wear', () => {
  it('goes to the party, and they put on new clothes', async () => {
    await replaceUnwearableArmor(member);
    expect(member.equipment.ARMOR.tag).toBe('g_a_clothes01');
    expect([held, member.inventory]).toEqual([[plate], []]);
  });

  it('is swapped for clothes the party has', async () => {
    const clothes = { tag: 'g_a_clothes01' };
    held.push(clothes);
    await replaceUnwearableArmor(member);
    expect(member.equipment.ARMOR).toBe(clothes);
    expect(held).toEqual([plate]);
  });

  it('is not touched when they can', async () => {
    mockCanWear = true;
    await replaceUnwearableArmor(member);
    expect(member.equipment.ARMOR).toBe(plate);
    member.equipment.ARMOR = undefined;
    await replaceUnwearableArmor(member);
    expect(member.equipment.ARMOR).toBeUndefined();
  });
});
