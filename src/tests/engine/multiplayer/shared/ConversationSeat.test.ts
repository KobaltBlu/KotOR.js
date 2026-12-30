import { describe, expect, it } from '@jest/globals';
import { ConversationSeat } from '@engine/multiplayer/shared/ConversationSeat';
import type { DialogBody } from '@engine/multiplayer/shared/ConversationSeat';

const NAMES = ['Luke', 'Bastila', 'Carth'];
const voter = (player: number, picked = false) => ({ player, picked });

const body = (changes: Partial<DialogBody> = {}): DialogBody => ({
  open: true, conversation: 1, resref: 'talk', owner: 50, listener: 10, speaker: 0, line: 1, entry: 0, waiting: true, replies: [0, 1],
  voting: false, seconds: 0, voters: [], skips: [], leaves: [], costly: [], payer: 0, camera: -1, ...changes,
});

function sit(self: number) {
  const clock = { now: 0 };
  const seat = new ConversationSeat({ self: () => self, nameOf: (id) => NAMES[id], now: () => clock.now });
  return { seat, clock };
}

describe('ConversationSeat', () => {
  it('leaves a private conversation to whoever started it', () => {
    const talk = body({ speaker: 11, voters: [voter(1)] });
    const others = sit(0).seat;
    others.take(talk);
    expect(others.look()).toEqual({ canPick: false, marked: -1, barred: [], notice: 'Only Bastila can answer here.' });
    const own = sit(1).seat;
    own.take(talk);
    expect(own.look()).toEqual({ canPick: true, marked: -1, barred: [], notice: '' });
  });

  it('lets everyone pick once when the group votes', () => {
    const { seat, clock } = sit(1);
    seat.take(body({ voting: true, voters: [voter(0), voter(1)] }));
    expect(seat.look()).toMatchObject({ canPick: true, notice: 'Pick a reply.' });
    seat.picked(1);
    expect(seat.canPick).toBe(false);
    seat.take(body({ voting: true, seconds: 20, voters: [voter(0), voter(1, true)] }));
    clock.now = 5;
    expect(seat.look()).toMatchObject({ canPick: false, marked: 1, notice: 'Waiting for Luke. 15 seconds left.' });
  });

  it('forgets the pick at the next line', () => {
    const { seat } = sit(1);
    const vote = { voting: true, voters: [voter(0), voter(1)] };
    seat.take(body(vote));
    seat.picked(1);
    seat.take(body({ ...vote, line: 2 }));
    expect(seat.look()).toMatchObject({ canPick: true, marked: -1 });
  });

  it('says who still has to agree to skip a line', () => {
    const line = body({ waiting: false, voters: [voter(0), voter(1)], skips: [1] });
    const luke = sit(0).seat;
    const bastila = sit(1).seat;
    luke.take(line);
    bastila.take(line);
    expect(luke.look()?.notice).toBe('Bastila wants to skip this line.');
    expect(bastila.look()?.notice).toBe('Waiting for Luke to skip this line.');
  });

  it('says nothing while there is only one thing to say', () => {
    const { seat } = sit(1);
    seat.take(body({ replies: [0], voters: [voter(0), voter(1)] }));
    expect(seat.look()).toMatchObject({ canPick: true, notice: '' });
  });

  it('says who wants to end the conversation, whatever else is going on', () => {
    const { seat } = sit(0);
    seat.take(body({ voting: true, voters: [voter(0), voter(1), voter(2)], leaves: [1, 2] }));
    expect(seat.look()?.notice).toBe('Bastila and Carth want to end this conversation.');
  });

  it('keeps what costs credits for the one who pays', () => {
    const vote = body({ voting: true, voters: [voter(0), voter(1)], costly: [1], payer: 1 });
    const [luke, bastila] = [sit(0).seat, sit(1).seat];
    for(const seat of [luke, bastila]) seat.take(vote);
    expect([luke.canPickReply(0), luke.canPickReply(1), bastila.canPickReply(1)]).toEqual([true, false, true]);
    expect(luke.look()).toMatchObject({ canPick: true, barred: [1], notice: 'Pick a reply. Only Bastila can pick what costs credits.' });
    expect(bastila.look()).toMatchObject({ barred: [], notice: 'Pick a reply.' });
    luke.take(body({ replies: [4], costly: [0], payer: 1 }));
    expect(luke.canPickReply(0)).toBe(false);
    expect(luke.look()?.notice).toBe('Only Bastila can pick what costs credits.');
  });
});
