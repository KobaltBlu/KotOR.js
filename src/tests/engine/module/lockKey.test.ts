/**
 * A lock with a key tag opens for whoever carries the key, whether or not
 * Key Required is set (Leviathan detention door: key tag set, not required).
 * @jest-environment node
 */
import { describe, expect, it, jest, beforeEach } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';

const state: any = {
  PartyManager: { party: [] as any[] },
  InventoryManager: {
    inventory: [] as any[],
    removeItem: (item: any) => {
      const i = state.InventoryManager.inventory.indexOf(item);
      if (i >= 0) state.InventoryManager.inventory.splice(i, 1);
    },
  },
};
jest.mock('@engine/runtime/GameState', () => ({ GameState: state }));

import { findKeyForLock, removeUsedKey } from '@engine/module/lockKey';

const item = (tag: string): any => ({ getTag: () => tag });

beforeEach(() => {
  state.PartyManager.party = [];
  state.InventoryManager.inventory = [];
});

describe('findKeyForLock', () => {
  it('finds the key in the party inventory for a party member, any case', () => {
    const pc: any = { inventory: [] };
    const card = item('lev40_detcard');
    state.PartyManager.party = [pc];
    state.InventoryManager.inventory = [item('g_i_medeqpmnt01'), card];
    expect(findKeyForLock(pc, 'LEV40_DetCard')).toBe(card);
  });

  it('finds a key in an equip slot, and an NPC key in its own inventory', () => {
    const ring = item('ring_key');
    const pc: any = { getItemInSlot: (slot: number) => (slot === 1 << 7 ? ring : undefined) };
    state.PartyManager.party = [pc];
    expect(findKeyForLock(pc, 'ring_key')).toBe(ring);

    const key = item('npc_key');
    const npc: any = { inventory: [key] };
    expect(findKeyForLock(npc, 'npc_key')).toBe(key);
  });

  it('finds nothing without a key tag or the key', () => {
    const pc: any = {};
    state.PartyManager.party = [pc];
    expect(findKeyForLock(pc, '')).toBeUndefined();
    expect(findKeyForLock(pc, 'missing')).toBeUndefined();
  });

  it('a used-up key leaves the party inventory', () => {
    const pc: any = { removeItem: jest.fn() };
    const card = item('card');
    state.PartyManager.party = [pc];
    state.InventoryManager.inventory = [card];
    removeUsedKey(pc, card);
    expect(state.InventoryManager.inventory).toHaveLength(0);
    expect(pc.removeItem).not.toHaveBeenCalled();
  });
});

describe('doors and placeables', () => {
  it('try the key whenever a key tag is set, not only when it is required', () => {
    const door = fs.readFileSync(srcPath('engine', 'module', 'door', 'Door.ts'), 'utf8');
    const plc = fs.readFileSync(srcPath('engine', 'module', 'Placeable.ts'), 'utf8');
    expect(door).toMatch(/if\(this\.isLocked\(\) && this\.keyName\.length\)\{\s*const keyItem = findKeyForLock\(object, this\.keyName\)/);
    expect(plc).toMatch(/attemptUnlockWithKey\(object: GameObject\)\{[\s\S]*?if\(!this\.isLocked\(\) \|\| !this\.keyName\.length\)\{ return; \}\s*const keyItem = findKeyForLock\(object, this\.keyName\)/);
  });
});
