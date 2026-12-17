/**
 * Scripts find and hand over items a creature holds in an equipped slot.
 * The Tusken Chieftain keeps his gaffi in his weapon hand; GetItemPossessedBy
 * must find it and ActionGiveItem must take it out of that hand.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import { srcPath } from '@/tests/helpers/paths';

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { PartyManager: { party: [] as any[] }, module: undefined as any, InventoryManager: {} },
}));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => !!o?.isCreatureMock }));

import { releaseItemFromOwner } from '@engine/actions/item-transfer';

const RIGHTHAND = 0x10;

function makeChief(item: any) {
  const equipment: Record<number, any> = { [RIGHTHAND]: item };
  const backpack: any[] = [];
  return {
    isCreatureMock: true,
    backpack,
    equipment,
    getItemInSlot: (slot: number) => equipment[slot],
    unequipSlot: (slot: number) => {
      const held = equipment[slot];
      delete equipment[slot];
      // Mirrors Item.onUnEquip: back to the backpack unless being removed.
      if (held && !held.removingFromPossessor) backpack.push(held);
    },
    removeItem: jest.fn(),
  };
}

describe('giving an equipped item', () => {
  it('takes it out of the slot without dropping it into the backpack', () => {
    const gaffi: any = { removingFromPossessor: false, getStackSize: () => 1, getTag: () => 'tat20_gaffichief', getBaseItemId: () => 0 };
    const chief = makeChief(gaffi);

    const released = releaseItemFromOwner(chief as any, gaffi);

    expect(released).toBe(gaffi);
    expect(chief.equipment[RIGHTHAND]).toBeUndefined();
    expect(chief.backpack).toHaveLength(0);
    expect(chief.removeItem).not.toHaveBeenCalled();
    expect(gaffi.removingFromPossessor).toBe(false);
  });
});

describe('GetItemPossessedBy (opcode 30)', () => {
  it('searches a creature backpack, then its equipped slots', () => {
    const src = fs.readFileSync(srcPath('engine', 'nwscript', 'NWScriptDefK1.ts'), 'utf8');
    const block = src.match(/name: "GetItemPossessedBy"[\s\S]*?\n  \},/)?.[0] ?? '';
    expect(block).toMatch(/isCreature\(args\[0\]\)/);
    expect(block).toMatch(/creature\.getItemByTag\(args\[1\]\)[\s\S]*?getItemInSlot\(1 << i\)/);
    expect(block).toMatch(/GameEngineType\.TSL \? 20 : 18/);
  });
});
