/**
 * Walking up to start a conversation is an untimed move. When the speaker
 * cannot be reached (Greeta behind the Czerka counter), the move gives up
 * rather than placing the walker on the speaker's spot.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const queuedMoves: any[] = [];

class FakeMove {
  params: Record<number, unknown> = {};
  setParameter(index: number, _type: number, value: unknown) { this.params[index] = value; }
}

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    Mode: 0,
    ActionFactory: { ActionMoveToPoint: FakeMove },
  },
}));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));
jest.mock('@engine/module/guards/isGameObject', () => ({ isGameObject: () => false }));
jest.mock('@engine/dialog/DLGObject', () => ({ DLGObject: { FromResRef: () => undefined } }));
jest.mock('@engine/actions/dialog-start', () => ({
  resolveBeginConversationDialog: () => undefined,
  resolveDialogStartOwner: () => undefined,
}));

import { ActionDialogObject } from '@engine/actions/ActionDialogObject';
import { ActionStatus } from '@core/enums/actions/ActionStatus';

describe('ActionDialogObject walk-up', () => {
  it('queues an untimed move toward a speaker out of range', () => {
    const target: any = { id: 1862, position: { x: -5.81, y: 0.26, z: 1.39 } };
    const owner: any = {
      position: { x: 6.43, y: 3.72, z: 1.39 },
      area: { id: 7 },
      actionQueue: { addFront: (a: any) => queuedMoves.push(a) },
    };
    const action = new ActionDialogObject();
    action.owner = owner;
    action.getParameter = ((i: number) => (i === 0 ? target : undefined)) as any;

    expect(action.update(0)).toBe(ActionStatus.IN_PROGRESS);
    expect(queuedMoves).toHaveLength(1);
    expect(queuedMoves[0].params[4]).toBe(1862);
    expect(queuedMoves[0].params[8]).toBe(0);
  });
});
