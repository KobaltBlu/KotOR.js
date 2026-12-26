/**
 * Which armour a creature puts on when told to wear its best.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const AddStrRef = jest.fn();
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/menu/actionMenuUsable', () => ({
  canCreatureEquipItem: (_creature: unknown, item: { allowed: boolean }) => item.allowed,
}));

import { GameState } from '@engine/runtime/GameState';
import { equipMostEffectiveArmour, findMostEffectiveArmour } from '@engine/module/creature/bestArmour';

const armour = (bonus: number, itemType = 33, allowed = true): any =>
  ({ baseItem: { itemType }, getACBonus: () => bonus, allowed });

function makeCreature(inventory: any[], worn?: any, options: any = {}): any {
  return {
    equipment: { ARMOR: worn },
    getInventory: () => inventory,
    getCommadable: () => options.commandable ?? true,
    isPartyMember: () => !!options.party,
    combatData: { combatState: !!options.fighting },
    actionQueue: { add: jest.fn() },
  };
}

beforeEach(() => {
  AddStrRef.mockClear();
  Object.assign(GameState, {
    FeedbackMessageManager: { AddStrRef },
    ActionFactory: {
      ActionEquipItem: class {
        parameters: unknown[] = [];
        setParameter(index: number, _type: unknown, value: unknown){ this.parameters[index] = value; }
      },
    },
  });
});

describe('best armour', () => {
  it('takes the highest armour class, clothing and robes included', () => {
    const robe = armour(7, 38);
    expect(findMostEffectiveArmour(makeCreature([armour(5), robe, armour(6)]))).toBe(robe);
  });

  it('ignores shields, belts and other things with an armour bonus', () => {
    const suit = armour(4, 31);
    expect(findMostEffectiveArmour(makeCreature([armour(9, 30), suit, armour(9, 39)]))).toBe(suit);
  });

  it('skips what the creature may not wear', () => {
    const light = armour(4);
    expect(findMostEffectiveArmour(makeCreature([armour(9, 36, false), light]))).toBe(light);
  });

  it('stays in the worn armour on a tie', () => {
    const worn = armour(6);
    const creature = makeCreature([armour(6)], worn);
    equipMostEffectiveArmour(creature);
    expect(creature.actionQueue.add).not.toHaveBeenCalled();
  });

  it('works for party members too', () => {
    const suit = armour(6);
    const creature = makeCreature([suit], armour(4), { party: true });
    equipMostEffectiveArmour(creature);
    expect(creature.actionQueue.add).toHaveBeenCalledWith(expect.objectContaining({ parameters: [suit, 2, 0] }));
  });

  it('changes nothing during a fight, and tells the player so', () => {
    const creature = makeCreature([armour(6)], undefined, { party: true, fighting: true });
    equipMostEffectiveArmour(creature);
    expect(creature.actionQueue.add).not.toHaveBeenCalled();
    expect(AddStrRef).toHaveBeenCalledWith(1506);
  });

  it('is an order, so a creature that cannot be commanded ignores it', () => {
    const creature = makeCreature([armour(6)], undefined, { commandable: false });
    equipMostEffectiveArmour(creature);
    expect(creature.actionQueue.add).not.toHaveBeenCalled();
  });
});
