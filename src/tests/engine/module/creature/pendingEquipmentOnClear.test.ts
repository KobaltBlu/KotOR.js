/**
 * An equipment change waiting in the round goes ahead at once when the attack
 * before it is cancelled, and a creature's claws and hide come off like the rest.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: { PartyManager: { getCurrentPlayer: (): unknown => undefined } } }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));

import { ActionType } from '@core/enums/actions/ActionType';
import { CreatureEquipmentService } from '@engine/module/creature/CreatureEquipmentService';
import { GameObjectActionService } from '@engine/module/game-object/GameObjectActionService';
import { createTestRuntimeContext } from '@engine/runtime/context';

describe('clearing orders', () => {
  it.each([true, false])('lets a waiting equipment change through behind an attack (keeping the unclearable: %s)', (keep) => {
    const equip = { type: ActionType.ActionEquipItem };
    const run = (type: ActionType) => {
      const actionQueue: any = [{ type, clearable: true, dispose: () => {} }];
      actionQueue.clear = () => { actionQueue.length = 0; };
      const calls: string[] = [];
      const host: any = {
        actionQueue,
        setComputedPath: () => {},
        combatRound: {
          clearAllAttacks: () => {},
          processPendingCombatActions: () => { calls.push('process'); actionQueue.unshift(equip); },
          clearActions: () => calls.push('clear'),
        },
      };
      new GameObjectActionService(host, {} as any).clearAllActions(keep);
      return { queue: [...actionQueue], calls };
    };
    const wipe = keep ? [] : ['clear'];
    expect(run(ActionType.ActionPhysicalAttacks)).toEqual({ queue: [equip], calls: ['process', ...wipe] });
    expect(run(ActionType.ActionWait)).toEqual({ queue: [], calls: wipe });
  });
});

describe('unequipping', () => {
  it.each(['CLAW1', 'CLAW2', 'CLAW3', 'HIDE'])('empties %s', (name) => {
    const item: any = { onUnEquip: jest.fn() };
    const host: any = { equipment: { [name]: item } };
    const service = new CreatureEquipmentService(host, createTestRuntimeContext());
    host.unequipSlot = (slot: number) => service.unequipSlot(slot);
    expect(service.unequipItem(item)).toBe(true);
    expect(host.equipment[name]).toBeUndefined();
    expect(item.onUnEquip).toHaveBeenCalledWith(host);
  });
});
