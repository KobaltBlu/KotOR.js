/**
 * Trying a locked object: the rattle, and "Locked" for the player only.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { reportLocked } from '@engine/actions/lockPicking';
import { GameState } from '@engine/runtime/GameState';

const leader: any = { name: 'leader' };
const SendLockedMessage = jest.fn();
const target: any = { playObjectSound: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(GameState as any, {
    PartyManager: { getCurrentPlayer: () => leader },
    FeedbackMessageManager: { SendLockedMessage },
  });
});

describe('reportLocked', () => {
  it('tells the player', () => {
    reportLocked(leader, target);
    expect(target.playObjectSound).toHaveBeenCalledTimes(1);
    expect(SendLockedMessage).toHaveBeenCalledWith(target);
  });

  it('is quiet for anyone else', () => {
    reportLocked({ name: 'npc' } as any, target);
    reportLocked(undefined, target);
    expect(target.playObjectSound).not.toHaveBeenCalled();
    expect(SendLockedMessage).not.toHaveBeenCalled();
  });
});
