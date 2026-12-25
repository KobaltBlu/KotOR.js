import { describe, expect, it } from '@jest/globals';
import { ReplyVote, RESULT_SECONDS, VOTE_SECONDS } from '@engine/multiplayer/shared/ReplyVote';

const dice = (...rolls: number[]) => () => rolls.shift() ?? 1;

describe('ReplyVote', () => {
  it('rolls once everyone has picked, and answers with the highest roll after showing it', () => {
    const vote = new ReplyVote(dice(40, 87));
    vote.pick(0, 2);
    expect(vote.update(1, [0, 1])).toBeUndefined();
    expect(vote.winner).toBeUndefined();
    vote.pick(1, 0);
    expect(vote.update(0.1, [0, 1])).toBeUndefined();
    expect(vote.winner).toBe(1);
    expect(vote.update(RESULT_SECONDS / 2, [0, 1])).toBeUndefined();
    expect(vote.update(RESULT_SECONDS / 2, [0, 1])).toBe(0);
  });

  it('keeps the first pick and takes none after the roll', () => {
    const vote = new ReplyVote(dice(5));
    expect(vote.pick(0, 1)).toBe(true);
    expect(vote.pick(0, 2)).toBe(false);
    vote.update(0.1, [0]);
    expect(vote.pick(1, 2)).toBe(false);
    expect(vote.update(RESULT_SECONDS, [0])).toBe(1);
  });

  it('waits for a first pick, then only so long for the others', () => {
    const vote = new ReplyVote(dice(10));
    vote.update(VOTE_SECONDS * 5, [0, 1]);
    expect(vote.winner).toBeUndefined();
    vote.pick(1, 3);
    vote.update(VOTE_SECONDS - 1, [0, 1]);
    expect(vote.winner).toBeUndefined();
    vote.update(1, [0, 1]);
    expect(vote.winner).toBe(1);
  });

  it('rolls again between players who tie for the highest', () => {
    const vote = new ReplyVote(dice(60, 60, 20, 30, 90));
    vote.pick(0, 0);
    vote.pick(1, 1);
    vote.pick(2, 2);
    vote.update(0.1, [0, 1, 2]);
    expect(vote.winner).toBe(1);
  });

  it('drops the pick of a player who has left', () => {
    const vote = new ReplyVote(dice(50));
    vote.pick(1, 1);
    vote.update(0.1, [0]);
    expect(vote.winner).toBeUndefined();
    expect(vote.secondsLeft).toBeUndefined();
  });
});
