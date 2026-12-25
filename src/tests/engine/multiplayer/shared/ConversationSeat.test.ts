import { describe, expect, it } from '@jest/globals';
import { ConversationSeat } from '@engine/multiplayer/shared/ConversationSeat';
import type { DialogBody } from '@engine/multiplayer/shared/ConversationSeat';

const NAMES = ['Luke', 'Bastila', 'Carth'];
const voter = (player: number, picked = false, reply = 0, roll = 0) => ({ player, picked, reply, roll });

const body = (changes: Partial<DialogBody> = {}): DialogBody => ({
  open: true, conversation: 1, resref: 'talk', owner: 50, listener: 10, line: 1, entry: 0, waiting: true, replies: [0, 1],
  voting: false, seconds: 0, winner: -1, voters: [], skips: [], leaves: [], ...changes,
});

function sit(self: number) {
  const clock = { now: 0 };
  const seat = new ConversationSeat({ self: () => self, nameOf: (id) => NAMES[id], now: () => clock.now });
  return { seat, clock };
}

describe('ConversationSeat', () => {
  it('lets everyone pick once when the group rolls', () => {
    const { seat, clock } = sit(1);
    seat.take(body({ voting: true, voters: [voter(0), voter(1)] }));
    expect(seat.look()).toMatchObject({ canPick: true, notice: 'Pick a reply. The highest roll decides.' });
    seat.picked(1);
    expect(seat.canPick).toBe(false);
    seat.take(body({ voting: true, seconds: 20, voters: [voter(0), voter(1, true)] }));
    clock.now = 5;
    expect(seat.look()).toMatchObject({ canPick: false, marked: 1, notice: 'Waiting for Luke. 15 seconds left.' });
  });

  it('shows every roll and points out the winning reply', () => {
    const { seat } = sit(1);
    seat.take(body({ voting: true, winner: 0, voters: [voter(0, true, 0, 87), voter(1, true, 1, 42), voter(2)] }));
    const look = seat.look();
    expect(look).toMatchObject({ canPick: false, marked: 0, notice: 'Luke wins with a roll of 87.' });
    expect(look?.tags).toEqual([' [Luke 87]', ' [Bastila 42]']);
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
});
