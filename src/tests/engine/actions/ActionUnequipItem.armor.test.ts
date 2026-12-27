/**
 * ActionUnequipItem takes body armor off: scripts that strip a disguise or
 * armor from a party member pass the ARMOR slot's item.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { PartyManager: { getCurrentPlayer: (): unknown => undefined } } }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));

import { CreatureEquipmentService } from '@engine/module/creature/CreatureEquipmentService';
import { createTestRuntimeContext } from '@engine/runtime/context';
import { ActionUnequipItem } from '@engine/actions/ActionUnequipItem';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ModuleCreatureArmorSlot } from '@core/enums/module/ModuleCreatureArmorSlot';

describe('ActionUnequipItem', () => {
  it('unequips an item worn in the ARMOR slot', () => {
    const armor: any = { tag: 'tat17_sandperdis' };
    const owner: any = {
      equipment: { ARMOR: armor },
      unequipSlot: jest.fn(),
    };
    const service = new CreatureEquipmentService(owner, createTestRuntimeContext());
    owner.unequipItem = (item: any) => service.unequipItem(item);
    const action = new ActionUnequipItem();
    action.owner = owner;
    action.getParameter = (() => armor) as any;

    expect(action.update(0)).toBe(ActionStatus.COMPLETE);
    expect(owner.unequipSlot).toHaveBeenCalledWith(ModuleCreatureArmorSlot.ARMOR);
  });

  it('shows the weapon change only for a hand, and only when it is not instant', () => {
    const [sword, mask]: any[] = [{}, {}];
    const drawn = (item: any, instant: number) => {
      const owner: any = { equipment: { RIGHTHAND: sword, HEAD: mask }, unequipItem: () => true, playDrawAnimation: jest.fn() };
      const action = new ActionUnequipItem();
      action.owner = owner;
      action.getParameter = ((index: number) => index === 0 ? item : instant) as any;
      action.update(0);
      return owner.playDrawAnimation.mock.calls.length;
    };
    expect([drawn(sword, 0), drawn(sword, 1), drawn(mask, 0)]).toEqual([1, 0, 0]);
  });
});
