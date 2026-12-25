import { describe, expect, it } from '@jest/globals';
import { ReplyVote, VOTE_SECONDS } from '@engine/multiplayer/shared/ReplyVote';

const dice = (...rolls: number[]) => () => rolls.shift() ?? 1;

describe('ReplyVote', () => {
  it('answers with the highest roll as soon as everyone has picked', () => {
    const vote = new ReplyVote(dice(40, 87));
    vote.pick(0, 2);
    expect(vote.update(1, [0, 1])).toBeUndefined();
    vote.pick(1, 0);
    expect(vote.update(0.1, [0, 1])).toBe(0);
  });

  it('keeps the first pick', () => {
    const vote = new ReplyVote(dice(5));
    expect(vote.pick(0, 1)).toBe(true);
    expect(vote.pick(0, 2)).toBe(false);
    expect(vote.update(0.1, [0])).toBe(1);
  });

  it('waits for a first pick, then only so long for the others', () => {
    const vote = new ReplyVote(dice(10));
    expect(vote.update(VOTE_SECONDS * 5, [0, 1])).toBeUndefined();
    vote.pick(1, 3);
    expect(vote.update(VOTE_SECONDS - 1, [0, 1])).toBeUndefined();
    expect(vote.update(1, [0, 1])).toBe(3);
  });

  it('rolls again between players who tie for the highest', () => {
    const vote = new ReplyVote(dice(60, 60, 20, 30, 90));
    vote.pick(0, 7);
    vote.pick(1, 8);
    vote.pick(2, 9);
    expect(vote.update(0.1, [0, 1, 2])).toBe(8);
  });

  it('is up to one player when they alone decide, however long they take', () => {
    const vote = new ReplyVote(dice(1, 100));
    vote.pick(1, 5);
    expect(vote.update(VOTE_SECONDS * 2, [0, 1], 0)).toBeUndefined();
    vote.pick(0, 3);
    expect(vote.update(0.1, [0, 1], 0)).toBe(3);
  });

  it('still waits for the others to pick for themselves', () => {
    const vote = new ReplyVote();
    vote.pick(0, 3);
    expect(vote.update(1, [0, 1], 0)).toBeUndefined();
    vote.pick(1, 5);
    expect(vote.update(0.1, [0, 1], 0)).toBe(3);
  });

  it('drops the pick of a player who has left', () => {
    const vote = new ReplyVote(dice(50));
    vote.pick(1, 1);
    expect(vote.update(0.1, [0])).toBeUndefined();
    expect(vote.secondsLeft).toBeUndefined();
  });
});
