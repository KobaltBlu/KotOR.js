/**
 * Clicking an NPC queues a clearable conversation, and the next click clears
 * it before queueing its own. Clicking twice must not line up two
 * conversations that play back to back. Conversations queued as unclearable
 * (scripts, the default) stay.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { ActionType } from '@core/enums/actions/ActionType';
import { GameObjectActionService } from '@engine/module/game-object/GameObjectActionService';

function action(type: number, clearable: boolean): any {
  return { type, clearable, dispose: () => {} };
}

function makeHost(queue: any[]): any {
  const actionQueue: any = queue;
  actionQueue.clear = () => { actionQueue.length = 0; };
  return { actionQueue, setComputedPath: () => {} };
}

describe('clearAllActions(skipUnclearable)', () => {
  it('removes a conversation queued as clearable', () => {
    const clicked = action(ActionType.ActionDialogObject, true);
    const host = makeHost([clicked]);
    new GameObjectActionService(host, {} as any).clearAllActions(true);
    expect([...host.actionQueue]).toEqual([]);
  });

  it('keeps unclearable conversation actions and waits', () => {
    const scripted = action(ActionType.ActionDialogObject, false);
    const pause = action(ActionType.ActionPauseDialog, false);
    const wait = action(ActionType.ActionWait, true);
    const move = action(ActionType.ActionMoveToPoint, true);
    const host = makeHost([scripted, pause, wait, move]);
    new GameObjectActionService(host, {} as any).clearAllActions(true);
    expect([...host.actionQueue]).toEqual([scripted, pause, wait]);
  });
});
