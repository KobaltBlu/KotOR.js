/**
 * Clicking an NPC queues a clearable conversation, and the next click clears
 * it before queueing its own. Clicking twice must not line up two
 * conversations that play back to back. Conversations queued by scripts go
 * the same way, as do waits. Only what is marked unclearable stays, and only
 * creatures have such orders.
 * @jest-environment node
 */
import { describe, expect, it } from '@jest/globals';
import { ActionType } from '@core/enums/actions/ActionType';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { ActionDialogObject } from '@engine/actions/ActionDialogObject';
import { GameObjectActionService } from '@engine/module/game-object/GameObjectActionService';

function action(type: number, clearable: boolean): any {
  return { type, clearable, dispose: () => {} };
}

function makeHost(queue: any[], objectType = GameObjectType.GameObject | GameObjectType.Creature): any {
  const actionQueue: any = queue;
  actionQueue.clear = () => { actionQueue.length = 0; };
  return { objectType, actionQueue, setComputedPath: () => {} };
}

describe('clearAllActions(skipUnclearable)', () => {
  it('removes a conversation queued as clearable', () => {
    const clicked = action(ActionType.ActionDialogObject, true);
    const host = makeHost([clicked]);
    new GameObjectActionService(host, {} as any).clearAllActions(true);
    expect([...host.actionQueue]).toEqual([]);
  });

  it('removes waits and scripted conversations, and keeps an entrance', () => {
    const entrance = action(ActionType.ActionAppear, false);
    const wait = action(ActionType.ActionWait, true);
    const host = makeHost([entrance, new ActionDialogObject(), wait]);
    new GameObjectActionService(host, {} as any).clearAllActions(true);
    expect([...host.actionQueue]).toEqual([entrance]);
  });

  it('removes everything from an object that is not a creature', () => {
    const host = makeHost([action(ActionType.ActionAppear, false)], GameObjectType.GameObject | GameObjectType.Placeable);
    new GameObjectActionService(host, {} as any).clearAllActions(true);
    expect([...host.actionQueue]).toEqual([]);
  });
});
