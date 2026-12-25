import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ConversationState } from '@core/enums/dialog/ConversationState';
import { TalkMove } from '@engine/multiplayer/shared/ConversationSeat';
import { HostConversation } from '@engine/multiplayer/shared/HostConversation';
import { RESULT_SECONDS } from '@engine/multiplayer/shared/ReplyVote';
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
    currentEntry: undefined, lastDialogEntry: entries[0], currentReplies: replies, state: ConversationState.WAITING_FOR_PC_CHOICE,
    onReplySelect: jest.fn(), playerSkipEntry: jest.fn(), endConversation: jest.fn(),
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

  it('goes on with what is left when a player drops out', () => {
    talk.move(HOST, TalkMove.Reply, 0);
    talk.update(0.1);
    players = [HOST];
    talk.update(0.1);
    talk.update(RESULT_SECONDS);
    expect(cutscene.onReplySelect).toHaveBeenCalledWith(replies[0]);
  });

  it('rolls between everyone and goes on with the winner\'s reply', () => {
    talk.update(0.1);
    talk.move(GUEST, TalkMove.Reply, 1);
    talk.update(0.1);
    // The others learn that someone picked, but not what.
    expect(talk.body()).toMatchObject({ voting: true, winner: -1, voters: [{ player: HOST, picked: false }, { player: GUEST, picked: true, reply: 0, roll: 0 }] });
    talk.move(HOST, TalkMove.Reply, 0);
    talk.update(0.1);
    const { winner, voters } = talk.body();
    expect(cutscene.onReplySelect).not.toHaveBeenCalled();
    talk.update(RESULT_SECONDS);
    expect(cutscene.onReplySelect).toHaveBeenCalledTimes(1);
    expect(cutscene.onReplySelect).toHaveBeenCalledWith(replies[voters.find((v) => v.player === winner)!.reply]);
  });

  it('takes anyone\'s answer when there is only one', () => {
    cutscene.currentReplies = [replies[0]];
    cutscene.conversationEpoch = 2;
    talk.update(0.1);
    expect(talk.body().voting).toBe(false);
    talk.move(GUEST, TalkMove.Reply, 0);
    expect(cutscene.onReplySelect).toHaveBeenCalledWith(replies[0]);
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
    expect(cutscene.playerSkipEntry).not.toHaveBeenCalled();
    expect(talk.body().skips).toEqual([GUEST]);
    talk.move(HOST, TalkMove.Skip);
    talk.update(0.1);
    expect(cutscene.playerSkipEntry).toHaveBeenCalledTimes(1);
  });

  it('sends the whole state of the vote', () => {
    talk.update(0.1);
    talk.move(GUEST, TalkMove.Reply, 1);
    talk.update(0.1);
    const topic = talk.topic();
    expect(decodeShared(SharedEvent.Dialog, topic.encode(new Map()))).toMatchObject({ ...talk.body(), seconds: expect.any(Number) });
  });
});
