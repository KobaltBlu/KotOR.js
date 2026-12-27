/**
 * A conversation flagged UnequipItems / UnequipHItem only hides item meshes;
 * the items stay equipped.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GameState } from '@engine/runtime/GameState';
import { CreatureEquipmentService } from '@engine/module/creature/CreatureEquipmentService';
import { GpuOdysseyModel } from '@engine/render/gpu/GpuOdysseyModel';
import { createTestRuntimeContext } from '@engine/runtime/context';

function makeItem(tag: string){
  const model = Object.create(GpuOdysseyModel.prototype) as GpuOdysseyModel;
  model.visible = true;
  return { tag, model };
}

function makeHost(){
  const unequipSlot = jest.fn();
  return {
    unequipSlot,
    UnequipItems: jest.fn(),
    UnequipHeadItem: jest.fn(),
    animationHideEquippedItemsActive: false,
    dialogHiddenItems: undefined as any,
    equipment: {
      RIGHTHAND: makeItem('g_w_lghtsbr01'),
      LEFTHAND: makeItem('g_w_shortswrd01'),
      HEAD: makeItem('g_a_helmet01'),
    } as any,
  };
}

describe('CreatureEquipmentService dialog item hiding', () => {
  it('hides the hand items without unequipping them, then shows them again', () => {
    const host = makeHost();
    const service = new CreatureEquipmentService(host as any, createTestRuntimeContext());

    service.hideEquippedItemsForDialog(true, false);
    expect(host.equipment.RIGHTHAND.model.visible).toBe(false);
    expect(host.equipment.LEFTHAND.model.visible).toBe(false);
    expect(host.equipment.HEAD.model.visible).toBe(true);
    expect(host.equipment.RIGHTHAND.tag).toBe('g_w_lghtsbr01');
    expect(host.UnequipItems).not.toHaveBeenCalled();
    expect(host.unequipSlot).not.toHaveBeenCalled();

    service.showEquippedItemsAfterDialog();
    expect(host.equipment.RIGHTHAND.model.visible).toBe(true);
    expect(host.equipment.LEFTHAND.model.visible).toBe(true);
    expect(host.dialogHiddenItems).toBeUndefined();
  });

  it('keeps the weapon equipped when the dialog never gets to show it again', () => {
    const host = makeHost();
    const service = new CreatureEquipmentService(host as any, createTestRuntimeContext());

    service.hideEquippedItemsForDialog(true, true);
    // A stunt conversation that ends in a module change skips the restore.
    expect(host.equipment.RIGHTHAND?.tag).toBe('g_w_lghtsbr01');
    expect(host.equipment.HEAD?.tag).toBe('g_a_helmet01');
    expect(host.UnequipHeadItem).not.toHaveBeenCalled();
  });

  it('leaves hand items hidden while a hiding animation still plays', () => {
    const host = makeHost();
    const service = new CreatureEquipmentService(host as any, createTestRuntimeContext());

    service.hideEquippedItemsForDialog(true, false);
    host.animationHideEquippedItemsActive = true;
    service.showEquippedItemsAfterDialog();
    expect(host.equipment.RIGHTHAND.model.visible).toBe(false);
  });
});

describe('headgear that is worn but not drawn', () => {
  const hidden = (tag: string, appearance: number, game = GameEngineType.TSL) => {
    (GameState as any).GameKey = game;
    const host = { getTag: () => tag, appearance };
    return new CreatureEquipmentService(host as any, createTestRuntimeContext()).hidesHeadgear();
  };

  it('is for Kreia, Visas and the hooded Handmaiden', () => {
    expect(hidden('Kreia', 455)).toBe(true);
    expect(hidden('VisasMarr', 463)).toBe(true);
    expect(hidden('Handmaiden', 454)).toBe(true);
    expect(hidden('Handmaiden', 638)).toBe(false);
    expect(hidden('Atton', 452)).toBe(false);
    expect(hidden('kreia', 455, GameEngineType.KOTOR)).toBe(false);
  });
});
