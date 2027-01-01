import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { CameraMode } from '@core/enums/dialog/CameraMode';
import { ConversationState } from '@core/enums/dialog/ConversationState';
import { TalkMove } from '@engine/multiplayer/shared/ConversationSeat';
import { HostConversation, PRIVATE_PATIENCE } from '@engine/multiplayer/shared/HostConversation';
import { decodeShared, SharedEvent } from '@engine/multiplayer/shared/sharedEvents';
import { GameState } from '@engine/runtime/GameState';

const HOST = 0;
const GUEST = 1;
const luke = { id: 10 };
const bastila = { id: 11 };
const shopkeeper = { id: 50 };
const replies = [{ name: 'yes' }, { name: 'no' }];
const entries = [{ name: 'hello' }];

let cutscene: any;
let players: number[];
let talk: HostConversation;

beforeEach(() => {
  players = [HOST, GUEST];
  cutscene = {
    active: true, conversationEpoch: 1, owner: shopkeeper, listener: luke, paused: false,
    dialog: { resref: 'talk', entryList: entries, replyList: replies },
    currentEntry: undefined, lastDialogEntry: entries[0], currentReplies: replies, state: ConversationState.WAITING_FOR_PC_CHOICE, cameraState: { mode: CameraMode.DIALOG },
    onReplySelect: jest.fn(), canSkipNow: jest.fn(() => true), playerSkip: jest.fn(), endConversation: jest.fn(),
  };
  (GameState as any).CutsceneManager = cutscene;
  talk = new HostConversation(() => players);
  talk.update(0);
});

const speaking = () => Object.assign(cutscene, { currentEntry: entries[0], state: ConversationState.LISTENING_TO_SPEAKER, currentReplies: [] });

describe('HostConversation', () => {
  it('gives everyone the same say, whoever is spoken to', () => {
    for(const [owner, listener] of [[shopkeeper, luke], [shopkeeper, bastila], [bastila, luke]]){
      Object.assign(cutscene, { owner, listener });
      expect(talk.body()).toMatchObject({ voting: true, voters: [{ player: HOST }, { player: GUEST }] });
    }
    talk.move(GUEST, TalkMove.Reply, 1);
    talk.update(0.1);
    expect(cutscene.onReplySelect).not.toHaveBeenCalled();
  });

  it('lets only the one who pays pick what costs credits', () => {
    const taking = { instructions: new Map([[0, { action: 1 }], [8, { action: 444 }]]) };
    const lines = [{ name: 'thanks', script: taking }, { name: 'fine' }];
    const reply = (index: number, script?: unknown) => ({ script, entries: [{ index }], dialog: { getEntryByIndex: (i: number) => lines[i] } });
    // One charges by itself, one through the line that follows, one not at all.
    cutscene.currentReplies = [reply(1, taking), reply(0), reply(1)];
    let payer: number | undefined = GUEST;
    talk = new HostConversation(() => players, undefined, undefined, () => payer);
    talk.update(0);
    expect(talk.body()).toMatchObject({ costly: [0, 1], payer: GUEST });
    talk.move(HOST, TalkMove.Reply, 0);
    talk.move(HOST, TalkMove.Reply, 1);
    expect(talk.body().voters).toEqual([{ player: HOST, picked: false }, { player: GUEST, picked: false }]);
    talk.move(HOST, TalkMove.Reply, 2);
    talk.move(GUEST, TalkMove.Reply, 0);
    expect(talk.body().voters).toEqual([{ player: HOST, picked: true }, { player: GUEST, picked: true }]);
    payer = undefined;
    expect(talk.body().payer).toBe(-1);
  });

  it('leaves a lone reply that costs credits to the one who pays', () => {
    const lone = { script: { instructions: new Map([[0, { action: 444 }]]) } };
    let payer: number | undefined = GUEST;
    talk = new HostConversation(() => players, undefined, undefined, () => payer);
    cutscene.currentReplies = [lone];
    talk.update(0);
    expect(talk.body()).toMatchObject({ voting: false, costly: [0], payer: GUEST });
    talk.move(HOST, TalkMove.Reply, 0);
    expect(cutscene.onReplySelect).not.toHaveBeenCalled();
    talk.move(GUEST, TalkMove.Reply, 0);
    expect(cutscene.onReplySelect).toHaveBeenCalledWith(lone);
    // Nobody is stuck when the one who pays has left.
    payer = undefined;
    expect(talk.body().costly).toEqual([]);
    talk.move(HOST, TalkMove.Reply, 0);
    expect(cutscene.onReplySelect).toHaveBeenCalledTimes(2);
  });

  it('goes on with what is left when a player drops out', () => {
    talk.move(HOST, TalkMove.Reply, 0);
    talk.update(0.1);
    players = [HOST];
    talk.update(0.1);
    expect(cutscene.onReplySelect).toHaveBeenCalledWith(replies[0]);
  });

  it('goes on with one of the picks as soon as everyone has picked', () => {
    talk.update(0.1);
    talk.move(GUEST, TalkMove.Reply, 1);
    talk.update(0.1);
    // The others learn that someone picked, but not what.
    expect(talk.body()).toMatchObject({ voting: true, voters: [{ player: HOST, picked: false }, { player: GUEST, picked: true }] });
    talk.move(HOST, TalkMove.Reply, 0);
    talk.update(0.1);
    expect(cutscene.onReplySelect).toHaveBeenCalledTimes(1);
    expect(replies).toContain(cutscene.onReplySelect.mock.calls[0][0]);
  });

  it('lets everyone pick their own path as a Jedi, and follows the host\'s', () => {
    const lines = ['k_pdan_saber12', 'k_pdan_saber14', 'k_pdan_saber13'].map((name) => ({ script: { name } }));
    const paths = lines.map((_, index) => ({ entries: [{ index }], dialog: { getEntryByIndex: (i: number) => lines[i] } }));
    const trained = jest.fn();
    talk = new HostConversation(() => players, trained);
    cutscene.currentReplies = paths;
    talk.update(0);
    talk.move(GUEST, TalkMove.Reply, 2);
    talk.update(100);
    expect(cutscene.onReplySelect).not.toHaveBeenCalled();
    talk.move(HOST, TalkMove.Reply, 0);
    talk.update(0.1);
    expect(cutscene.onReplySelect.mock.calls).toEqual([[paths[0]]]);
    expect(trained.mock.calls).toEqual(expect.arrayContaining([[GUEST, 4], [HOST, 3]]));
  });

  it('takes anyone\'s answer when there is only one', () => {
    cutscene.currentReplies = [replies[0]];
    cutscene.conversationEpoch = 2;
    talk.update(0.1);
    expect(talk.body().voting).toBe(false);
    talk.move(GUEST, TalkMove.Reply, 0);
    expect(cutscene.onReplySelect).toHaveBeenCalledWith(replies[0]);
  });

  it('asks for no answer while the next line waits for its actors', () => {
    cutscene.currentReplies = [replies[0]];
    cutscene.conversationEpoch = 2;
    cutscene.pendingParticipantEntry = entries[0];
    talk.update(0.1);
    expect(talk.body()).toMatchObject({ waiting: false, replies: [] });
    talk.move(GUEST, TalkMove.Reply, 0);
    expect(cutscene.onReplySelect).not.toHaveBeenCalled();
    cutscene.pendingParticipantEntry = undefined;
    expect(talk.body().waiting).toBe(true);
  });

  it('ends the conversation once the whole group wants to', () => {
    talk.move(GUEST, TalkMove.Leave);
    talk.update(0.1);
    expect(cutscene.endConversation).not.toHaveBeenCalled();
    talk.move(HOST, TalkMove.Leave);
    talk.update(0.1);
    expect(cutscene.endConversation).toHaveBeenCalledWith(true);
  });

  it('skips a line once the whole group wants to', () => {
    speaking();
    talk.update(0.1);
    talk.move(GUEST, TalkMove.Skip);
    talk.update(0.1);
    expect(cutscene.playerSkip).not.toHaveBeenCalled();
    expect(talk.body().skips).toEqual([GUEST]);
    talk.move(HOST, TalkMove.Skip);
    talk.update(0.1);
    expect(cutscene.playerSkip).toHaveBeenCalledTimes(1);
  });

  it('asks nobody to skip what can\'t be skipped', () => {
    speaking();
    talk.update(0.1);
    cutscene.canSkipNow.mockReturnValue(false);
    talk.move(GUEST, TalkMove.Skip);
    expect(talk.body().skips).toEqual([]);
    cutscene.canSkipNow.mockReturnValue(true);
    expect(talk.body().skips).toEqual([]);
  });

  it('keeps what players wanted while a scene holds the conversation', () => {
    speaking();
    talk.update(0.1);
    talk.move(GUEST, TalkMove.Skip);
    talk.move(HOST, TalkMove.Skip);
    cutscene.canSkipNow.mockReturnValue(false);
    talk.update(0.1);
    expect(cutscene.playerSkip).not.toHaveBeenCalled();
    expect(talk.body().skips).toEqual([]);
    cutscene.canSkipNow.mockReturnValue(true);
    talk.update(0.1);
    expect(cutscene.playerSkip).toHaveBeenCalledTimes(1);
  });

  describe('in private', () => {
    beforeEach(() => {
      cutscene.privateOwner = bastila;
      talk = new HostConversation(() => players, undefined, (creature: any) => creature === bastila ? GUEST : HOST);
      talk.update(0);
    });

    it('takes answers from the owner alone, at once', () => {
      expect(talk.body()).toMatchObject({ speaker: bastila.id, voting: false, voters: [{ player: GUEST }] });
      talk.move(HOST, TalkMove.Reply, 0);
      talk.update(0.1);
      expect(cutscene.onReplySelect).not.toHaveBeenCalled();
      talk.move(GUEST, TalkMove.Reply, 1);
      expect(cutscene.onReplySelect.mock.calls).toEqual([[replies[1]]]);
    });

    it('lets only the owner skip and leave', () => {
      speaking();
      talk.move(HOST, TalkMove.Skip);
      talk.move(HOST, TalkMove.Leave);
      talk.update(0.1);
      expect(cutscene.playerSkip).not.toHaveBeenCalled();
      expect(cutscene.endConversation).not.toHaveBeenCalled();
      talk.move(GUEST, TalkMove.Skip);
      talk.update(0.1);
      expect(cutscene.playerSkip).toHaveBeenCalledTimes(1);
      talk.move(GUEST, TalkMove.Leave);
      talk.update(0.1);
      expect(cutscene.endConversation).toHaveBeenCalledWith(true);
    });

    it('is broken off when the owner is gone', () => {
      players = [HOST];
      talk.update(0.1);
      expect(cutscene.endConversation).toHaveBeenCalledWith(true);
    });

    it('is broken off when the owner never answers, but not while someone speaks or the game is paused', () => {
      speaking();
      talk.update(PRIVATE_PATIENCE * 2);
      Object.assign(cutscene, { currentEntry: undefined, currentReplies: replies, state: ConversationState.WAITING_FOR_PC_CHOICE });
      talk.update(PRIVATE_PATIENCE);
      talk.update(0);
      expect(cutscene.endConversation).not.toHaveBeenCalled();
      talk.update(1);
      expect(cutscene.endConversation).toHaveBeenCalledWith(true);
    });
  });

  it('counts a computer\'s pages, whose choices are there at once', () => {
    const [first, second] = [{ name: 'menu' }, { name: 'functions' }];
    const page = (entry: any) => Object.assign(cutscene, { currentEntry: undefined, lastDialogEntry: entry, currentReplies: [...replies] });
    cutscene.dialog.entryList = [first, second];
    page(first);
    talk.update(0.1);
    const lines = [talk.body().line];
    // On to another page, and then to one that leads back to itself.
    for(const entry of [second, second, first]){
      talk.move(HOST, TalkMove.Reply, 0);
      page(entry);
      talk.update(0.1);
      expect(talk.body()).toMatchObject({ entry: cutscene.dialog.entryList.indexOf(entry), voters: [{ picked: false }, { picked: false }] });
      lines.push(talk.body().line);
      talk.update(0.1);
      expect(talk.body().line).toBe(lines[lines.length - 1]);
    }
    expect(lines.map((line) => line - lines[0])).toEqual([0, 1, 2, 3]);
  });

  it('counts a line once, from its first word to its choices', () => {
    speaking();
    talk.update(0.1);
    const { line } = talk.body();
    Object.assign(cutscene, { currentEntry: undefined, currentReplies: [...replies], state: ConversationState.WAITING_FOR_PC_CHOICE });
    talk.update(0.1);
    talk.update(0.1);
    expect(talk.body().line).toBe(line);
  });

  it('sends the whole state of the vote', () => {
    talk.update(0.1);
    talk.move(GUEST, TalkMove.Reply, 1);
    talk.update(0.1);
    const topic = talk.topic();
    expect(decodeShared(SharedEvent.Dialog, topic.encode(new Map(), new Set()))).toMatchObject({ ...talk.body(), seconds: expect.any(Number) });
  });

  it('tells which area camera the scene is seen from, also when a script picked it mid-line', () => {
    speaking();
    expect(talk.body().camera).toBe(-1);
    const before = talk.topic().mark;
    cutscene.cameraState = { mode: CameraMode.PLACEABLE, cameraID: 22 };
    expect(talk.body().camera).toBe(22);
    expect(talk.topic().mark).not.toBe(before);
  });
});
