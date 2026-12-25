/**
 * TSL's second weapon set lists the same weapons as the first.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/save/CurrentGame', () => ({ CurrentGame: {} }));
jest.mock('@engine/actions/itemTransfer', () => ({ notifyModuleItemAcquired: () => {} }));

import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { InventoryManager } from '@engine/managers/InventoryManager';

const { RIGHTHAND, LEFTHAND, RIGHTHAND2, LEFTHAND2, ARMOR } = ModuleCreatureArmorSlot;
const item = (name: string, equipableSlots: number): any => ({ name, baseItem: { equipableSlots, droidOrHuman: 0 } });

describe('items offered for a weapon slot', () => {
  const names = (slot: number) => InventoryManager.getInventory(slot, {} as any).map((i: any) => i.name);

  beforeEach(() => {
    InventoryManager.inventory = [
      item('blaster', RIGHTHAND | LEFTHAND),
      item('rifle', RIGHTHAND),
      item('robe', ARMOR),
    ];
  });

  it('lists the main-hand weapons for the second main hand', () => {
    expect(names(RIGHTHAND2)).toEqual(names(RIGHTHAND));
    expect(names(RIGHTHAND2)).toEqual(['blaster', 'rifle']);
  });

  it('lists the off-hand weapons for the second off hand', () => {
    expect(names(LEFTHAND2)).toEqual(['blaster']);
  });

  it('leaves other slots alone', () => {
    expect(names(ARMOR)).toEqual(['robe']);
  });
});
