/**
 * Who may start a conversation, and how close they walk first. When the
 * speaker cannot be reached (Greeta behind the Czerka counter), the untimed
 * walk gives up rather than placing the walker on the speaker's spot.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Vector3 } from '@math';

const queuedMoves: any[] = [];

class FakeMove {
  params: Record<number, unknown> = {};
  setParameter(index: number, _type: number, value: unknown) { this.params[index] = value; }
}

const mockState: any = {
  Mode: 0,
  ActionFactory: { ActionMoveToPoint: FakeMove },
  PartyManager: { party: [] as any[] },
  CutsceneManager: { releaseWorldFadeHold: jest.fn(), setDialogNonDependantNames: jest.fn(), startConversation: jest.fn(), conversationEpoch: 0 },
};
jest.mock('@engine/runtime/GameState', () => ({ get GameState() { return mockState; } }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: (o: any) => o?.kind === 'creature' }));
jest.mock('@engine/module/guards/isPlaceable', () => ({ isPlaceable: (o: any) => o?.kind === 'placeable' }));
jest.mock('@engine/module/guards/isDoor', () => ({ isDoor: () => false }));
jest.mock('@engine/module/guards/isGameObject', () => ({ isGameObject: () => false }));
jest.mock('@engine/actions/useRange', () => ({
  getUseRange: (_o: any, t: any) => ({ point: t.position, range: 1.5 }),
  isInUseRange: (o: any, t: any, extra: number) => o.position.distanceTo(t.position) <= 1.6 + extra,
}));
jest.mock('@engine/dialog/DLGObject', () => ({ DLGObject: { FromResRef: (): undefined => undefined } }));
jest.mock('@engine/actions/dialogStart', () => ({
  resolveBeginConversationDialog: () => ({}),
  resolveDialogStartOwner: (a: any) => a,
}));

import { ActionDialogObject } from '@engine/actions/ActionDialogObject';
import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { GameEngineType } from '@core/enums/engine/GameEngineType';

const creature = (x: number, over: any = {}): any => ({
  kind: 'creature', id: 1862, position: new Vector3(x, 0, 0), area: { id: 7 },
  isDead: () => false, getCommadable: () => true, setAnimationState: jest.fn(), rememberDialogFacing: jest.fn(),
  actionQueue: { addFront: (a: any) => queuedMoves.push(a) }, ...over,
});

function talk(owner: any, target: any, useRange = 1, ignoreRange = 0){
  const params: any[] = [target, '', 0, useRange, ignoreRange];
  const action = new ActionDialogObject();
  action.owner = owner;
  action.getParameter = ((i: number) => params[i]) as any;
  action.setParameter = ((i: number, _t: number, v: any) => { params[i] = v; }) as any;
  return action;
}

beforeEach(() => {
  queuedMoves.length = 0;
  mockState.GameKey = GameEngineType.KOTOR;
  mockState.PartyManager.party = [];
  mockState.CutsceneManager.startConversation.mockClear();
  mockState.CutsceneManager.releaseWorldFadeHold.mockClear();
});

describe('ActionDialogObject walk-up', () => {
  it('a click walks to use range plus a metre, without a time limit', () => {
    expect(talk(creature(0), creature(4)).update(0)).toBe(ActionStatus.IN_PROGRESS);
    expect(queuedMoves).toHaveLength(1);
    expect(queuedMoves[0].params[4]).toBe(1862);
    expect(queuedMoves[0].params[6]).toBe(2.5);
    expect(queuedMoves[0].params[8]).toBe(0);
  });

  it('talks from where the walk ended when that is within 10 m', () => {
    const action = talk(creature(0), creature(9));
    action.update(0);
    expect(action.update(0)).toBe(ActionStatus.COMPLETE);
    expect(queuedMoves).toHaveLength(1);
    expect(mockState.CutsceneManager.startConversation).toHaveBeenCalled();
  });

  it('walks again when still more than 10 m away', () => {
    const action = talk(creature(0), creature(11));
    action.update(0);
    expect(action.update(0)).toBe(ActionStatus.IN_PROGRESS);
    expect(queuedMoves).toHaveLength(2);
  });

  it('a script order starts at once from any distance', () => {
    expect(talk(creature(0), creature(40), 1, 1).update(0)).toBe(ActionStatus.COMPLETE);
    expect(queuedMoves).toHaveLength(0);
  });
});

describe('ActionDialogObject refusals', () => {
  const dead = { isDead: () => true };
  const refused = (owner: any, target: any) => {
    expect(talk(owner, target).update(0)).toBe(ActionStatus.FAILED);
    expect(mockState.CutsceneManager.startConversation).not.toHaveBeenCalled();
    expect(mockState.CutsceneManager.releaseWorldFadeHold).toHaveBeenCalled();
  };

  it('nobody talks to the dead', () => refused(creature(0), creature(1, dead)));
  it('the dead do not talk', () => refused(creature(0, dead), creature(1)));
  it('someone who takes no orders is left alone', () => refused(creature(0), creature(1, { getCommadable: () => false })));

  it('nothing starts while the whole party is down', () => {
    mockState.PartyManager.party = [creature(0, dead), creature(0, dead)];
    refused(creature(0), creature(1));
  });

  it('a downed companion can still be spoken to', () => {
    const mate = creature(1, dead);
    mockState.PartyManager.party = [creature(0), mate];
    expect(talk(creature(0), mate).update(0)).toBe(ActionStatus.COMPLETE);
  });

  it('a plot object without vitality can speak, others cannot', () => {
    const box = { ...creature(1, dead), kind: 'placeable', plot: true };
    expect(talk(creature(0), box).update(0)).toBe(ActionStatus.COMPLETE);
    mockState.CutsceneManager.startConversation.mockClear();
    refused(creature(0), { ...box, plot: false });
  });
});

describe('ActionDialogObject with a companion', () => {
  it.each([[GameEngineType.TSL, 1], [GameEngineType.KOTOR, 0]])('only TSL remembers which way they faced (%s)', (game, times) => {
    const mate = creature(1);
    mockState.GameKey = game;
    mockState.PartyManager.party = [creature(0), mate];
    talk(creature(0), mate).update(0);
    expect(mate.rememberDialogFacing).toHaveBeenCalledTimes(times);
  });
});
