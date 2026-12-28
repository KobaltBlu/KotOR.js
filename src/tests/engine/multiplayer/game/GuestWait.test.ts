import { beforeEach, describe, expect, it } from '@jest/globals';
import { GuestWait, guestWaitNotice } from '@engine/multiplayer/game/GuestWait';
import { HostStage } from '@engine/multiplayer/session/HostStage';

let now: number;
let wait: GuestWait;
const look = (stage: HostStage, state: { isDone?: boolean; isInLobby?: boolean; isReceiving?: boolean; hasLobby?: boolean } = {}) =>
  wait.look({ stage, isDone: false, isInLobby: false, isReceiving: false, ...state });
const done = { isDone: true };

beforeEach(() => {
  now = 0;
  wait = new GuestWait(() => now);
});

describe('a guest who waits for the host', () => {
  it.each([HostStage.Idle, HostStage.MakingHero, HostStage.Waiting, HostStage.Playing])('holds on their character (stage %i)', (stage) => {
    expect(look(stage, done)).toBe('box');
    expect(look(stage)).toBe('none');
  });

  it('has them back in the lobby until the host starts something', () => {
    const isIn = { ...done, hasLobby: true };
    expect(look(HostStage.Idle, isIn)).toBe('lobby');
    expect(look(HostStage.MakingHero, isIn)).toBe('box');
    expect(look(HostStage.Waiting, isIn)).toBe('box');
    expect(look(HostStage.Idle, { hasLobby: true })).toBe('none');
  });

  it('goes to the load screen with the host, and stays until the game arrives', () => {
    expect(look(HostStage.Loading, done)).toBe('load');
    now = 60;
    expect(look(HostStage.Playing, done)).toBe('load');
    now = 65;
    expect(look(HostStage.Playing, done)).toBe('load');
  });

  it('goes back to the box when a scene keeps them out, but not while the game is on its way', () => {
    look(HostStage.Loading, done);
    look(HostStage.Playing, done);
    now = 30;
    expect(look(HostStage.Playing, { ...done, isReceiving: true })).toBe('load');
    now = 41;
    expect(look(HostStage.Playing, done)).toBe('box');
    expect(look(HostStage.Playing, done)).toBe('box');
  });

  it('takes someone in the lobby along, but nobody who is still making a character', () => {
    expect(look(HostStage.Loading)).toBe('none');
    expect(look(HostStage.Loading, { isInLobby: true })).toBe('load');
    // The load screen now hides the lobby.
    expect(look(HostStage.Loading)).toBe('load');
    expect(look(HostStage.Idle)).toBe('none');
  });

  it('says what the host is doing', () => {
    expect(guestWaitNotice(HostStage.MakingHero, 'Dace')).toBe('Waiting for Dace to finish their character.');
    expect(guestWaitNotice(HostStage.Idle, 'Dace')).toBe('Waiting for Dace to start the game.');
    expect(guestWaitNotice(HostStage.Playing, 'Dace')).toBe("Waiting to join Dace's game.");
  });
});
