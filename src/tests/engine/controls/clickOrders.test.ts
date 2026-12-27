/**
 * What clicking the selected object does to the orders already given.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ActionType } from '@core/enums/actions/ActionType';
import { clearOrdersForClick, isWalkingToTalk } from '@engine/controls/clickOrders';

const player = (fighting: boolean) => ({ combatData: { combatState: fighting }, clearAllActions: jest.fn() }) as any;
const creature = (hostile: boolean, dead = false) =>
  ({ objectType: GameObjectType.GameObject | GameObjectType.Creature, isHostile: () => hostile, isDead: () => dead }) as any;
const container = { objectType: GameObjectType.GameObject | GameObjectType.Placeable } as any;

describe('orders when the selected object is clicked', () => {
  it.each([
    ['a container', container],
    ['a friendly person', creature(false)],
    ['a corpse', creature(true, true)],
  ])('breaks off a fight for %s', (_what, target) => {
    const pc = player(true);
    clearOrdersForClick(pc, target);
    expect(pc.clearAllActions).toHaveBeenCalledWith(true);
  });

  it('adds an attack to the round that is already running', () => {
    const pc = player(true);
    clearOrdersForClick(pc, creature(true));
    expect(pc.clearAllActions).not.toHaveBeenCalled();
  });

  it('leaves the orders alone for a mine the character has no skill for', () => {
    const mine = (skilled: boolean) => ({
      objectType: GameObjectType.GameObject | GameObjectType.Trigger, canBeWorkedOnBy: () => skilled,
    }) as any;
    const pc = player(false);
    clearOrdersForClick(pc, mine(false));
    expect(pc.clearAllActions).not.toHaveBeenCalled();
    clearOrdersForClick(pc, mine(true));
    expect(pc.clearAllActions).toHaveBeenCalledWith(true);
  });

  it('takes no clicks on the way to talk to someone', () => {
    const doing = (...types: ActionType[]) => ({ actionQueue: types.map((type) => ({ type })) }) as any;
    expect(isWalkingToTalk(doing(ActionType.ActionMoveToPoint, ActionType.ActionDialogObject))).toBe(true);
    expect(isWalkingToTalk(doing(ActionType.ActionMoveToPoint))).toBe(false);
    expect(isWalkingToTalk(doing())).toBe(false);
    expect(isWalkingToTalk(undefined)).toBe(false);
  });

  it('starts a fresh fight outside combat', () => {
    const pc = player(false);
    clearOrdersForClick(pc, creature(true));
    expect(pc.clearAllActions).toHaveBeenCalledWith(true);
  });
});
