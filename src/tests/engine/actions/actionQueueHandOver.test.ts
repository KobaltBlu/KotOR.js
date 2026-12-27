import '@engine/module';
import { describe, expect, jest, test } from '@jest/globals';
import { Action } from '@engine/actions/Action';
import { ActionQueue } from '@engine/actions/ActionQueue';
import { ActionStatus } from '@core/enums/actions/ActionStatus';

describe('ActionQueue hand-over', () => {
  const order = (status: ActionStatus, onUpdate: () => void = () => {}) => {
    const action = new Action(-1, 0xFFFF);
    const update = jest.fn(() => { onUpdate(); return status; });
    action.update = update;
    return { action, update };
  };

  test('an order handed over by another starts in the same update', () => {
    const queue = new ActionQueue();
    const swing = order(ActionStatus.IN_PROGRESS);
    const combat = order(ActionStatus.WAITING, () => queue.unshift(swing.action));
    queue.add(combat.action);
    queue.process(0.1);
    expect(swing.update).toHaveBeenCalledTimes(1);
    expect([...queue]).toEqual([swing.action]);
  });

  test('a finished order leaves the next one for the following update', () => {
    const queue = new ActionQueue();
    const next = order(ActionStatus.IN_PROGRESS);
    queue.add(order(ActionStatus.COMPLETE).action);
    queue.add(next.action);
    queue.process(0.1);
    expect(next.update).not.toHaveBeenCalled();
  });
});
