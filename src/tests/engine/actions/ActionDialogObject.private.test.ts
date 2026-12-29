/**
 * A script can answer someone who starts a conversation with a private one of
 * its own. In multiplayer that one takes the place of the ordinary one.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockGame: any = { Mode: 0, ActionFactory: {}, PartyManager: { party: [] }, CutsceneManager: { active: false, startsPrivately: false } };
let mockIsHost = true;
const mockBegin = jest.fn(() => ({ resref: 'dan13_dorak' }));

jest.mock('@engine/runtime/GameState', () => ({ GameState: mockGame }));
jest.mock('@engine/multiplayer/multiplayerRole', () => ({ isMultiplayerHost: () => mockIsHost, isRemotelyPlayed: () => false }));
jest.mock('@engine/module/guards/isCreature', () => ({ isCreature: () => true }));
jest.mock('@engine/module/guards/isGameObject', () => ({ isGameObject: () => false }));
jest.mock('@engine/dialog/DLGObject', () => ({ DLGObject: { FromResRef: (): undefined => undefined } }));
jest.mock('@engine/actions/dialogStart', () => ({
  resolveBeginConversationDialog: () => mockBegin(),
  resolveDialogStartOwner: (): undefined => undefined,
}));

import { ActionStatus } from '@core/enums/actions/ActionStatus';
import { ActionDialogObject } from '@engine/actions/ActionDialogObject';

let queue: any[];
let onDialog: jest.Mock<() => void>;

function start(isPrivate: boolean): ActionStatus {
  const position = { x: 0, y: 0, z: 0, distanceTo: () => 0 };
  const target: any = { id: 2, position, actionQueue: queue, onDialog, setFacingObject(){}, heardStrings: [], isDead: () => false, getCommadable: () => true };
  const action = new ActionDialogObject();
  action.owner = { id: 1, position, area: { id: 7 }, actionQueue: [], setFacingObject(){}, setAnimationState(){}, isDead: () => false } as any;
  action.getParameter = ((i: number) => (i === 0 ? target : i === 2 ? Number(isPrivate) : undefined)) as any;
  return action.update(0);
}

const privateStart = () => {
  const action = new ActionDialogObject();
  action.getParameter = ((i: number) => (i === 2 ? 1 : undefined)) as any;
  return action;
};

beforeEach(() => {
  queue = [];
  onDialog = jest.fn();
  mockIsHost = true;
  mockBegin.mockClear();
  mockGame.CutsceneManager = { active: false, startsPrivately: false, startConversation: jest.fn(), setDialogNonDependantNames(){} };
});

describe('starting a private conversation', () => {
  it('tells OnDialog, which starts it, that it is private', () => {
    const seen: boolean[] = [];
    onDialog.mockImplementation(() => { seen.push(mockGame.CutsceneManager.startsPrivately); });
    start(true);
    start(false);
    expect(seen).toEqual([true, false]);
  });

  it('forgets that it was private when OnDialog fails', () => {
    onDialog.mockImplementation(() => { throw new Error('broken'); });
    expect(() => start(true)).toThrow('broken');
    expect(mockGame.CutsceneManager.startsPrivately).toBe(false);
  });

  it('takes the place of the ordinary one when OnDialog asks for it', () => {
    onDialog.mockImplementation(() => { queue.push(privateStart()); });
    expect(start(false)).toBe(ActionStatus.COMPLETE);
    expect(mockBegin).not.toHaveBeenCalled();
  });

  it('changes nothing in a game for one', () => {
    mockIsHost = false;
    onDialog.mockImplementation(() => { queue.push(privateStart()); });
    start(false);
    expect(mockBegin).toHaveBeenCalled();
  });
});
