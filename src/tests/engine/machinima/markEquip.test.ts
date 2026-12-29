/**
 * What a mark puts in a character's hands, and what it leaves there.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';
import { ResourceLoader } from '@engine/loaders';
import { MachinimaDirector } from '@engine/machinima/MachinimaDirector';
import { Item } from '@engine/module/Item';
import { GFFObject } from '@core/resource/GFFObject';
import { GameState } from '@engine/runtime/GameState';

const holder = () => {
  const equipment: any = {};
  const key = (slot: number) => (slot === ModuleCreatureArmorSlot.RIGHTHAND ? 'RIGHTHAND' : 'LEFTHAND');
  return {
    equipment,
    equipItem: jest.fn(async (slot: number, item: any) => { equipment[key(slot)] = item; }),
    unequipSlot: jest.fn((slot: number) => { equipment[key(slot)] = undefined; }),
  };
};

describe("the mark's items", () => {
  beforeEach(() => {
    (GameState as any).Module = { Area: { Item } };
    jest.spyOn(Item.prototype, 'initProperties').mockImplementation(() => {});
    jest.spyOn(ResourceLoader, 'loadCachedResource').mockImplementation(() => new GFFObject().getExportBuffer());
  });
  afterEach(() => { jest.restoreAllMocks(); });

  it('stay in the hand when it goes back to the mark', async () => {
    const who = holder();
    await MachinimaDirector.equipMark(who, { rightHand: 'G_W_Lghtsbr01' });
    const saber = who.equipment.RIGHTHAND;
    expect(saber).toBeInstanceOf(Item);
    await MachinimaDirector.equipMark(who, { rightHand: 'g_w_lghtsbr01' });
    expect(who.equipment.RIGHTHAND).toBe(saber);
    expect(who.equipItem).toHaveBeenCalledTimes(1);
  });

  it('are swapped for another item, and taken away for none', async () => {
    const who = holder();
    await MachinimaDirector.equipMark(who, { rightHand: 'g_w_lghtsbr01' });
    const saber = who.equipment.RIGHTHAND;
    await MachinimaDirector.equipMark(who, { rightHand: 'g_w_lghtsbr02' });
    expect(who.equipment.RIGHTHAND).not.toBe(saber);
    await MachinimaDirector.equipMark(who, { rightHand: null });
    expect(who.equipment.RIGHTHAND).toBeUndefined();
  });
});
