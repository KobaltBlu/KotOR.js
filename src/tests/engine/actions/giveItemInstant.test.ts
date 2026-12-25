/**
 * GiveItem (instant) moves an item: it leaves whoever holds it and lands on the
 * target. Scripts empty an inventory with "while first item is valid, give it
 * away" (the Leviathan cell setup strips the party into a locker), so an item
 * that stays behind loops the script forever.
 * @jest-environment node
 */
import { describe, expect, it, jest, beforeEach } from '@jest/globals';

const state: any = {
  PartyManager: { party: [] as any[], Player: undefined as any },
  InventoryManager: {
    inventory: [] as any[],
    acquireItem: (item: any) => { state.InventoryManager.inventory.push(item); return item; },
    removeItem: (item: any) => {
      const i = state.InventoryManager.inventory.indexOf(item);
      if (i >= 0) state.InventoryManager.inventory.splice(i, 1);
      return item;
    },
  },
  module: { area: { creatures: [] as any[], placeables: [] as any[], stores: [] as any[] }, scripts: {} },
};

jest.mock('@engine/runtime/GameState', () => ({ GameState: state }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => o?.kind === 'creature' }));
jest.mock('@engine/module/guards/isPlaceable', () => ({ isPlaceable: (o: any) => o?.kind === 'placeable' }));
jest.mock('@engine/module/guards/isStore', () => ({ isStore: (o: any) => o?.kind === 'store' }));
jest.mock('@engine/module/guards/isItem', () => ({ isItem: (o: any) => o?.kind === 'item' }));

import { findItemHolder, giveItemNow } from '@engine/actions/itemTransfer';
import { setBagOwners } from '@engine/multiplayer/bags/guestBags';
import { forgetLockers, ownContents, setLockers } from '@engine/multiplayer/hero/ownLocker';

function item(tag: string): any {
  return { kind: 'item', tag, removingFromPossessor: false, getStackSize: () => 1, getTag: () => tag, getName: () => tag, baseItemId: 1, baseItem: {} };
}

function creature(party = false): any {
  const equipment: Record<number, any> = {};
  const c: any = {
    kind: 'creature',
    isPC: party,
    inventory: [] as any[],
    equipment,
    isPartyMember: () => party,
    getItemInSlot: (slot: number) => equipment[slot],
    unequipSlot: (slot: number) => {
      const held = equipment[slot];
      delete equipment[slot];
      if (held && !held.removingFromPossessor) state.InventoryManager.inventory.push(held);
    },
    addItem: (i: any) => c.inventory.push(i),
    removeItem: (i: any) => { c.inventory.splice(c.inventory.indexOf(i), 1); return i; },
  };
  return c;
}

function locker(): any {
  const l: any = { kind: 'placeable', inventory: [] as any[] };
  l.addItem = (i: any) => l.inventory.push(i);
  l.getTag = () => 'Footlocker';
  return l;
}

beforeEach(() => {
  state.InventoryManager.inventory = [];
  state.PartyManager.party = [];
  state.module.area.creatures = [];
  state.module.area.placeables = [];
});

describe('GiveItem', () => {
  it('empties the party inventory into a locker one first-item at a time', () => {
    const pc = creature(true);
    state.PartyManager.party = [pc];
    state.PartyManager.Player = pc;
    state.InventoryManager.inventory = [item('a'), item('b'), item('c')];
    const box = locker();

    let guard = 0;
    while (state.InventoryManager.inventory[0] && guard++ < 10) {
      giveItemNow(state.InventoryManager.inventory[0], box);
    }

    expect(guard).toBe(3);
    expect(state.InventoryManager.inventory).toHaveLength(0);
    expect(box.inventory.map((i: any) => i.tag)).toEqual(['a', 'b', 'c']);
  });

  it('takes an equipped item out of its slot without dropping it in the backpack', () => {
    const pc = creature(true);
    state.PartyManager.party = [pc];
    const saber = item('saber');
    pc.equipment[0x10] = saber;
    const box = locker();

    expect(findItemHolder(saber)).toBe(pc);
    giveItemNow(saber, box);

    expect(pc.equipment[0x10]).toBeUndefined();
    expect(state.InventoryManager.inventory).toHaveLength(0);
    expect(box.inventory).toEqual([saber]);
  });

  it('moves an item out of an NPC backpack', () => {
    const npc = creature(false);
    const key = item('key');
    npc.inventory.push(key);
    state.module.area.creatures = [npc];
    const box = locker();

    giveItemNow(key, box);

    expect(npc.inventory).toHaveLength(0);
    expect(box.inventory).toEqual([key]);
  });

  it('leaves the item alone when the target cannot hold items', () => {
    const npc = creature(false);
    const key = item('key');
    npc.inventory.push(key);
    state.module.area.creatures = [npc];

    expect(giveItemNow(key, { kind: 'door' } as any)).toBe(false);
    expect(npc.inventory).toEqual([key]);
  });
});

describe('GiveItem with a guest\'s hero', () => {
  let host: any, hero: any, bag: any[], lockers: any[];

  beforeEach(() => {
    host = Object.assign(creature(true), { id: 1 });
    hero = Object.assign(creature(true), { id: 7, npcId: 1000 });
    bag = [];
    lockers = [];
    state.module.filename = 'END_M01AA';
    state.PartyManager.party = [host, hero];
    state.PartyManager.Player = host;
    state.InventoryManager.inventory = [item('sword')];
    setBagOwners(new Map([[7, bag]]));
    forgetLockers();
    setLockers(hero, lockers);
  });

  it('keeps what goes into a container theirs', () => {
    const medpac = item('medpac');
    bag.push(medpac);
    const box = locker();

    expect(findItemHolder(medpac)).toBe(hero);
    giveItemNow(medpac, box);

    expect([bag, box.inventory]).toEqual([[], []]);
    expect(ownContents(lockers, box)).toEqual([medpac]);
    expect(lockers).toMatchObject([{ area: 'end_m01aa', tag: 'footlocker' }]);
  });

  it('takes off what they wear, for them alone to find', () => {
    const clothes = item('clothes');
    hero.equipment[0x2] = clothes;
    const box = locker();

    giveItemNow(clothes, box);

    expect(hero.equipment[0x2]).toBeUndefined();
    expect([ownContents(lockers, box), box.inventory]).toEqual([[clothes], []]);
  });

  it('puts story items and the host\'s things where everyone finds them', () => {
    const key = Object.assign(item('key'), { plot: 1 });
    state.InventoryManager.inventory.push(key);
    const box = locker();

    giveItemNow(key, box);
    giveItemNow(state.InventoryManager.inventory[0], box);

    expect(box.inventory.map((i: any) => i.tag)).toEqual(['key', 'sword']);
    expect(ownContents(lockers, box)).toBeUndefined();
  });

  it('moves things between them and the host', () => {
    const [sword] = state.InventoryManager.inventory;
    giveItemNow(sword, hero);
    expect([bag, state.InventoryManager.inventory]).toEqual([[sword], []]);
    giveItemNow(sword, host);
    expect([bag, state.InventoryManager.inventory]).toEqual([[], [sword]]);
  });
});
