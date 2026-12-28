/**
 * Clearing a creature's orders takes the resume of a paused conversation along.
 * The conversation then goes on by itself instead of waiting for ever.
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { ActionType } from "@core/enums/actions/ActionType";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { ActionPauseDialog } from "@engine/actions/ActionPauseDialog";
import { ActionResumeDialog } from "@engine/actions/ActionResumeDialog";
import { GameObjectActionService } from "@engine/module/game-object/GameObjectActionService";

function makeHost(queue: any[]): any {
  const actionQueue: any = queue;
  actionQueue.clear = () => { actionQueue.length = 0; };
  return { objectType: GameObjectType.GameObject | GameObjectType.Creature, actionQueue, setComputedPath: () => {} };
}

describe("clearing a paused conversation's orders", () => {
  it.each([true, false])("lets the conversation go on (keeping the unclearable: %s)", (keep) => {
    // tar_m08aa k_ptar_calofade: Pause → Wait → Resume, then EffectHorrified.
    const pause = new ActionPauseDialog();
    const resume = new ActionResumeDialog();
    const wait = { type: ActionType.ActionWait, clearable: true, dispose: () => {} };
    const move = { type: ActionType.ActionMoveToPoint, clearable: true, dispose: () => {} };
    const host = makeHost([pause, wait, resume, move]);
    const onResumeCleared = jest.fn();
    new GameObjectActionService(host, { onResumeCleared } as any).clearAllActions(keep);

    expect([...host.actionQueue]).toEqual([]);
    expect(onResumeCleared.mock.calls).toEqual([[host]]);
  });
});
