/**
 * Lightweight CreaturePerceptionService unit coverage.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const mockSignalAutoPause = jest.fn();
jest.mock('@engine/runtime/GameState', () => ({
  GameState: {
    AutoPauseManager: {
      SignalAutoPauseEvent: (...args: unknown[]) => mockSignalAutoPause(...args),
      RefreshEnemySightedLatch: jest.fn(),
    },
  },
}));
jest.mock('@engine/runtime/context', () => {
  const actual = jest.requireActual('@engine/runtime/context') as Record<string, unknown>;
  return { ...actual, getDefaultRuntimeContext: () => ({ isReadyToProcessEvents: () => true }) };
});

import { CreaturePerceptionService } from '@engine/module/creature/CreaturePerceptionService';
import { PerceptionMask } from '@engine/enums/engine/PerceptionMask';
import { createTestRuntimeContext } from '@engine/runtime/context';

function makeHost(overrides: Record<string, unknown> = {}) {
  return {
    perceptionList: [] as Array<{ object?: unknown; objectId?: number; data: number }>,
    ...overrides,
  };
}

describe('CreaturePerceptionService', () => {
  it('hasSeenObject treats self as seen and checks perceptionList SEEN bit', () => {
    const host = makeHost();
    const service = new CreaturePerceptionService(host as any, createTestRuntimeContext());
    const other = { id: 42 };

    expect(service.hasSeenObject(host as any)).toBe(true);
    expect(service.hasSeenObject(other as any)).toBe(false);

    host.perceptionList.push({ object: other, objectId: 42, data: PerceptionMask.HEARD });
    expect(service.hasSeenObject(other as any)).toBe(false);

    host.perceptionList[0].data = PerceptionMask.SEEN;
    expect(service.hasSeenObject(other as any)).toBe(true);
  });

  it('updatePerceptionList returns early when the host is dead', () => {
    const host = makeHost({
      isDead: () => true,
      perceptionTimer: 0,
    });
    const service = new CreaturePerceptionService(host as any, createTestRuntimeContext({
      isReadyToProcessEvents: () => true,
    }));

    expect(service.updatePerceptionList(1)).toBe(true);
    expect((host as { perceptionTimer?: number }).perceptionTimer).toBe(0);
  });

  it('a hostile coming into sight of the player does not auto-pause', () => {
    // Enemy Sighted auto-pause belongs to passive selection, which latches
    // while any enemy stays in view; perception firing it per creature
    // re-paused the game the moment the player unpaused.
    const enemy: any = {
      id: 7,
      position: { x: 5, y: 0, z: 0 },
      isDead: () => false,
      isStealthedOrInvisible: () => false,
    };
    const seen: unknown[] = [];
    const player: any = makeHost({
      isDead: () => false,
      spawned: true,
      perceptionTimer: 3,
      position: { distanceTo: () => 5 },
      area: { creatures: [enemy], triggers: [] },
      getPerceptionRangePrimary: () => 20,
      getPerceptionRangeSecondary: () => 20,
      hasLineOfSight: () => true,
      doSpotDetection: () => true,
      doListenDetection: () => true,
      isHostile: () => true,
      resetExcitedDuration: jest.fn(),
      notifyPerceptionSeenObject: (o: unknown, s: boolean) => { if(s) seen.push(o); },
      notifyPerceptionHeardObject: jest.fn(),
    });
    const service = new CreaturePerceptionService(player, createTestRuntimeContext({
      isReadyToProcessEvents: () => true,
      getCurrentPlayer: () => player,
      getParty: () => [player],
    }));

    service.updatePerceptionList(0);

    expect(seen).toEqual([enemy]);
    expect(mockSignalAutoPause).not.toHaveBeenCalled();
  });
});
