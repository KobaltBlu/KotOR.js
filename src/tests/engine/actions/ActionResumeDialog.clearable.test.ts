/**
 * Conversation Pause/Resume must survive ClearAllActions(1) / SetState.
 * @jest-environment node
 */
import { describe, expect, it } from "@jest/globals";
import { ActionType } from "@core/enums/actions/ActionType";
import { ActionPauseDialog } from "@engine/actions/ActionPauseDialog";
import { ActionResumeDialog } from "@engine/actions/ActionResumeDialog";
import { GameObjectActionService } from "@engine/module/game-object/GameObjectActionService";

function makeHost(queue: any[]): any {
  const actionQueue: any = queue;
  actionQueue.clear = () => { actionQueue.length = 0; };
  return { actionQueue, setComputedPath: () => {} };
}

describe("dialog control action clearability", () => {
  it("ClearAllActions(1) keeps a conversation's Pause, Wait and Resume", () => {
    // tar_m08aa k_ptar_calofade: Pause → Wait → Resume, then EffectHorrified
    // ClearAllActions(1) must not drop Resume or the dialog hangs paused.
    const pause = new ActionPauseDialog();
    const resume = new ActionResumeDialog();
    expect(pause.clearable).toBe(false);
    expect(resume.clearable).toBe(false);

    const wait = { type: ActionType.ActionWait, clearable: true, dispose: () => {} };
    const move = { type: ActionType.ActionMoveToPoint, clearable: true, dispose: () => {} };
    const host = makeHost([pause, wait, resume, move]);
    new GameObjectActionService(host, {} as any).clearAllActions(true);

    expect([...host.actionQueue]).toEqual([pause, wait, resume]);
  });
});
