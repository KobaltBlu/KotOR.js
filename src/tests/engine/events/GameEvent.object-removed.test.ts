/**
 * A queued event whose object has been removed from the game is thrown away.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const mockLive = new Set<number>();

jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    GameObjectManager: {
      GetObjectById: (id: number) => (mockLive.has(id) ? { id } : undefined),
    },
  },
}));

import { GameEvent } from '@engine/events/GameEvent';

function eventOn(objectId: number): GameEvent {
  const event = new GameEvent();
  event.setObjectId(objectId);
  return event;
}

describe('GameEvent.isObjectRemoved', () => {
  it('is false while the object still exists', () => {
    mockLive.add(42);
    expect(eventOn(42).isObjectRemoved()).toBe(false);
  });

  it('is true once the object has been removed', () => {
    mockLive.delete(43);
    expect(eventOn(43).isObjectRemoved()).toBe(true);
  });

  it('is false for events with no object (module events, saved sentinel)', () => {
    expect(eventOn(0).isObjectRemoved()).toBe(false);
    expect(eventOn(GameEvent.INVALID_OBJECT_ID).isObjectRemoved()).toBe(false);
  });
});
