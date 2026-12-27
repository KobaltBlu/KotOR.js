/**
 * Steering by hand cancels queued walks every frame without interrupting the run itself.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));

import { ActionType } from '@core/enums/actions/ActionType';
import { GameObjectActionService } from '@engine/module/game-object/GameObjectActionService';

function steer(...types: ActionType[]){
  const host: any = {
    actionQueue: types.map((type) => ({ type, dispose: jest.fn() })),
    setComputedPath: jest.fn(),
    clearLocomotionState: jest.fn(),
  };
  new GameObjectActionService(host, {} as any).cancelLocomotionActions();
  return host;
}

describe('cancelLocomotionActions', () => {
  it('leaves the walk or run playing when no walk was queued', () => {
    const host = steer(ActionType.ActionUseObject);
    expect(host.clearLocomotionState).toHaveBeenCalledWith(false, true);
    expect(host.actionQueue).toHaveLength(1);
  });

  it('stops it when a queued walk is cancelled', () => {
    const host = steer(ActionType.ActionMoveToPoint);
    expect(host.clearLocomotionState).toHaveBeenCalledWith(false, false);
    expect(host.actionQueue).toHaveLength(0);
  });
});
