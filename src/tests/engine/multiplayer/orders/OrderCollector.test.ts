import { describe, expect, it } from '@jest/globals';
import { ActionType } from '@core/enums/actions/ActionType';
import { CombatActionType } from '@core/enums/combat/CombatActionType';
import { decodeOrder, encodeOrder, makeOrder, OrderKind } from '@engine/multiplayer/orders/Order';
import { OrderCollector } from '@engine/multiplayer/orders/OrderCollector';

const swing = (target: number, featId = -1): any => ({
  actionType: featId < 0 ? CombatActionType.ATTACK : CombatActionType.ATTACK_USE_FEAT, target: { id: target }, featId, spellId: -1,
});

function creature(): any {
  const actionQueue: any = [];
  actionQueue.clear = () => { actionQueue.length = 0; };
  return { actionQueue, combatRound: { scheduledActionList: [], disengaged: false } };
}

describe('Order', () => {
  it('survives the trip', () => {
    const order = makeOrder(OrderKind.CastFromItem, { target: 7, item: 9, value: 40, extra: 2 });
    expect(decodeOrder(order.kind, encodeOrder(order))).toEqual(order);
  });

  it('is undefined for an unknown kind', () => {
    expect(decodeOrder(9999, encodeOrder(makeOrder(OrderKind.Attack)))).toBeUndefined();
  });
});

describe('OrderCollector', () => {
  it('turns queued attacks and actions into orders and empties the queues', () => {
    const pc = creature();
    pc.combatRound.scheduledActionList.push(swing(5), swing(6, 28));
    pc.actionQueue.push({ type: ActionType.ActionCombat, parameters: [] });
    pc.actionQueue.push({ type: ActionType.ActionOpenDoor, parameters: [{ value: 12 }] });
    const orders = new OrderCollector().collect(pc);
    expect(orders).toEqual([
      makeOrder(OrderKind.Attack, { target: 5 }),
      makeOrder(OrderKind.Attack, { target: 6, value: 28 }),
      makeOrder(OrderKind.OpenDoor, { target: 12 }),
    ]);
    expect(pc.combatRound.scheduledActionList).toHaveLength(0);
    expect(pc.actionQueue).toHaveLength(0);
  });

  it('keeps the host\'s queue on show and never sends it back', () => {
    const pc = creature();
    const collector = new OrderCollector();
    collector.show(pc, [{ serial: 1, action: swing(5) }, { serial: 2, action: swing(5) }]);
    expect(collector.collect(pc)).toEqual([]);
    expect(pc.combatRound.scheduledActionList).toHaveLength(2);
  });

  it('cancels an entry the player removed', () => {
    const pc = creature();
    const collector = new OrderCollector();
    collector.show(pc, [{ serial: 1, action: swing(5) }, { serial: 2, action: swing(5) }]);
    pc.combatRound.scheduledActionList.pop();
    expect(collector.collect(pc)).toEqual([makeOrder(OrderKind.Cancel, { value: 2 })]);
    expect(collector.collect(pc)).toEqual([]);
  });

  it('sends one disengage, not a cancel for each entry', () => {
    const pc = creature();
    const collector = new OrderCollector();
    collector.show(pc, [{ serial: 1, action: swing(5) }]);
    pc.combatRound.scheduledActionList = [];
    pc.combatRound.disengaged = true;
    expect(collector.collect(pc)).toEqual([makeOrder(OrderKind.Disengage)]);
  });

  it('keeps an attack queued just before the host\'s list arrives', () => {
    const pc = creature();
    const collector = new OrderCollector();
    pc.combatRound.scheduledActionList.push(swing(8));
    collector.show(pc, [{ serial: 1, action: swing(5) }]);
    expect(collector.collect(pc)).toEqual([makeOrder(OrderKind.Attack, { target: 8 })]);
  });
});
