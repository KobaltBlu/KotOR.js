import '@engine/module';
import { describe, expect, jest, test } from '@jest/globals';
import { Action } from '@engine/actions/Action';
import { ActionQueue } from '@engine/actions/ActionQueue';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ActionType } from '@core/enums/actions/ActionType';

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

  test('a finished order lets the next one start in the same update, from zero', () => {
    jest.spyOn(performance, 'now').mockReturnValue(0);
    const queue = new ActionQueue();
    const next = order(ActionStatus.IN_PROGRESS);
    queue.add(order(ActionStatus.COMPLETE).action);
    queue.add(next.action);
    queue.process(0.1);
    expect(next.update.mock.calls).toEqual([[0]]);
    jest.restoreAllMocks();
  });

  test('after a walk or a jump the next order waits for the following update', () => {
    for(const type of [ActionType.ActionMoveToPoint, ActionType.ActionJumpToPoint, ActionType.ActionJumpToObject]){
      const queue = new ActionQueue();
      const moved = order(ActionStatus.COMPLETE), next = order(ActionStatus.IN_PROGRESS);
      moved.action.type = type;
      queue.add(moved.action);
      queue.add(next.action);
      queue.process(0.1);
      expect(next.update).not.toHaveBeenCalled();
    }
  });

  test('orders that take long leave the rest for the following update', () => {
    const now = jest.spyOn(performance, 'now').mockReturnValue(0);
    const queue = new ActionQueue();
    const next = order(ActionStatus.IN_PROGRESS);
    queue.add(order(ActionStatus.COMPLETE, () => now.mockReturnValue(5)).action);
    queue.add(next.action);
    queue.process(0.1);
    expect(next.update).not.toHaveBeenCalled();
    jest.restoreAllMocks();
  });

  test('a queue that grows without end loses its oldest orders', () => {
    const queue = new ActionQueue();
    for(let i = 0; i < 700; i++) queue.add(order(ActionStatus.IN_PROGRESS).action);
    queue.process(0.1);
    expect(queue).toHaveLength(500);
    for(let i = 0; i < 700; i++) queue.add(order(ActionStatus.IN_PROGRESS).action);
    queue[0].clearable = false;
    queue.process(0.1);
    expect(queue).toHaveLength(0);
  });
});
