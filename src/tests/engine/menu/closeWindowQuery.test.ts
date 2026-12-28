/**
 * Closing the window during a game asks first.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { EngineState } from '@engine/enums/engine/EngineState';
import { askBeforeClosing } from '@engine/menu/closeWindowQuery';
import { GameState } from '@engine/runtime/GameState';

const gs = GameState as any;
let box: any;

beforeEach(() => {
  box = {
    shown: false,
    isVisible: () => box.shown,
    showConfirmDialog: jest.fn((_text: number, ok: () => void, cancel: () => void) => Object.assign(box, { shown: true, ok, cancel })),
  };
  Object.assign(gs, {
    module: {}, State: EngineState.RUNNING,
    MenuManager: { InGameConfirm: box },
    controls: { leaveFreeLook: jest.fn() },
    AutoPauseManager: { SetPausedByCombat: (on: boolean) => { gs.State = on ? EngineState.PAUSED : EngineState.RUNNING; } },
  });
});

describe('closing the window', () => {
  it('waits for the answer with the game paused and free look left', () => {
    const quit = jest.fn();
    expect(askBeforeClosing(quit)).toBe(true);
    expect(box.showConfirmDialog.mock.calls[0][0]).toBe(42348);
    expect(gs.State).toBe(EngineState.PAUSED);
    expect(gs.controls.leaveFreeLook).toHaveBeenCalled();
    expect(quit).not.toHaveBeenCalled();
    box.ok();
    expect(quit).toHaveBeenCalledTimes(1);
  });

  it('goes on with the game when refused, unless it was paused before', () => {
    askBeforeClosing(() => {});
    box.cancel();
    expect(gs.State).toBe(EngineState.RUNNING);
    gs.State = EngineState.PAUSED;
    askBeforeClosing(() => {});
    box.cancel();
    expect(gs.State).toBe(EngineState.PAUSED);
  });

  it('is not held up without a game, or when the question cannot be shown', () => {
    box.showConfirmDialog = jest.fn();
    expect(askBeforeClosing(() => {})).toBe(false);
    expect(gs.State).toBe(EngineState.RUNNING);
    gs.module = undefined;
    expect(askBeforeClosing(() => {})).toBe(false);
  });
});
