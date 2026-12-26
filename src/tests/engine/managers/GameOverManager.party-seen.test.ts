/**
 * Fallen companions get up five seconds after the last enemy that sees the
 * party. An enemy close by that has noticed nobody does not hold them down.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/pathfinding/openWalkLocation', () => ({ findOpenWalkLocation: () => false }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/save/SaveGame', () => ({ SaveGame: {} }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: {} }));
jest.mock('@engine/runtime/ModuleLoadCoordinator', () => ({ ModuleLoadCoordinator: {} }));
const mockReputation = jest.fn(() => 0);
jest.mock('@engine/managers/FactionManager', () => ({ FactionManager: { GetReputation: () => mockReputation() } }));

import { GameOverManager } from '@engine/managers/GameOverManager';
import { GameState } from '@engine/runtime/GameState';
import { PerceptionMask } from '@engine/enums/engine/PerceptionMask';
import { Vector3 } from '@math';

const leader: any = { position: new Vector3(0, 0, 0) };
const enemy = (perceptionList: any[]): any => ({ position: new Vector3(2, 0, 0), perceptionList, isDead: () => false });
const seen = (...creatures: any[]) => {
  (GameState as any).module = { area: { creatures } };
  return GameOverManager.hasVisibleHostileToParty();
};

beforeEach(() => {
  mockReputation.mockReturnValue(0);
  (GameState as any).PartyManager = { party: [leader] };
});

describe('GameOverManager.hasVisibleHostileToParty', () => {
  it('an enemy two metres away that has noticed nobody does not count', () => {
    expect(seen(enemy([]))).toBe(false);
    expect(seen(enemy([{ object: {}, data: PerceptionMask.SEEN }]))).toBe(false);
    expect(seen(enemy([{ object: leader, data: PerceptionMask.HEARD }]))).toBe(false);
  });

  it('an enemy that sees a party member does, a neutral one does not', () => {
    const watcher = enemy([{ object: leader, data: PerceptionMask.SEEN }]);
    expect(seen(watcher)).toBe(true);
    mockReputation.mockReturnValue(50);
    expect(seen(watcher)).toBe(false);
  });
});
