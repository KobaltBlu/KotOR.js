/**
 * GetNearestObjects reaches 30 for hostiles. Everything else reaches 10 in
 * TSL and while the pad drives K1 (the console builds), and 30 in K1 on PC.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

const mockState: any = {
  GameKey: 'KOTOR',
  CursorManager: { isClientCombatMode: () => false, selectedObject: undefined, setReticleSelectedObject: jest.fn() },
  AutoPauseManager: { SignalAutoPauseEvent: jest.fn() },
  PartyManager: { party: [] },
  State: 0,
  module: undefined,
};

jest.mock('@engine/managers/PartyManager', () => ({ PartyManager: { party: [] as unknown[] } }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: mockState }));
jest.mock('@engine/render/FollowerCamera', () => ({
  FollowerCamera: { setFocusObject: jest.fn(), clearFocusObject: jest.fn() },
}));
jest.mock('@engine/managers/ResolutionManager', () => ({ ResolutionManager: { addResolution: () => {} } }));
jest.mock('@engine/pathfinding/visualLos', () => ({ hasVisualLos: () => true }));

import { Vector3 } from '@math';
import { GameObjectManager, nearestObjectRange } from '@engine/managers/GameObjectManager';
import { GameObjectType } from '@core/enums/module/GameObjectType';
import { setPadInputActive } from '@engine/controls/padActiveInput';

const player: any = { id: 1, area: {}, position: new Vector3(0, 0, 0), getFacing: () => 0 };

/** A useable container straight ahead of the player, `dist` away. */
function container(dist: number): any {
  return {
    id: 2, objectType: GameObjectType.Placeable, area: {},
    position: new Vector3(0, dist, 0), isUseable: () => true,
  };
}

/** A hostile creature straight ahead of the player, `dist` away. */
function hostile(dist: number): any {
  return {
    id: 3, objectType: GameObjectType.Creature, area: {},
    position: new Vector3(0, dist, 0),
    isDead: () => false, hasSeenObject: () => true, isHostile: () => true,
  };
}

function nearest(objects: any[]) {
  mockState.module = {
    area: {
      placeables: objects.filter((o) => o.objectType === GameObjectType.Placeable),
      creatures: objects.filter((o) => o.objectType === GameObjectType.Creature),
      doors: [], triggers: [],
    },
  };
  player.hasSeenObject = () => true;
  return GameObjectManager.getNearestObjects(player).around;
}

afterEach(() => {
  mockState.GameKey = 'KOTOR';
  setPadInputActive(false);
});

describe('nearestObjectRange', () => {
  it('hostiles always reach 30', () => {
    expect(nearestObjectRange(true, true)).toBe(30);
    expect(nearestObjectRange(true, false)).toBe(30);
  });

  it('the rest reach 10 with the short range, else 30', () => {
    expect(nearestObjectRange(false, true)).toBe(10);
    expect(nearestObjectRange(false, false)).toBe(30);
  });
});

describe('getNearestObjects ranges', () => {
  it('K1 with mouse and keyboard keeps a container 15 away', () => {
    expect(nearest([container(15)])).toHaveLength(1);
  });

  it('K1 with the pad drops a container 15 away, keeps one 8 away', () => {
    setPadInputActive(true);
    expect(nearest([container(15)])).toHaveLength(0);
    expect(nearest([container(8)])).toHaveLength(1);
  });

  it('TSL drops a container 15 away with any input', () => {
    mockState.GameKey = 'TSL';
    expect(nearest([container(15)])).toHaveLength(0);
  });

  it('settles objects past 30 by distance alone, and keeps one right at 30', () => {
    const far = hostile(30.01), edge = hostile(30);
    far.isDead = jest.fn(() => false);
    expect(nearest([far, edge])).toEqual([edge]);
    expect(far.isDead).not.toHaveBeenCalled();
  });

  it('a placeable marked hostile counts as an enemy, and TSL sees it from further off', () => {
    mockState.GameKey = 'TSL';
    const conductor = { ...container(15), getAppearance: () => ({ hostile: true }), getReputation: () => 0 };
    expect(nearest([conductor])).toHaveLength(1);
    expect(GameObjectManager.isNearestHostile(conductor)).toBe(true);
    const friendly = { ...conductor, getReputation: () => 50 };
    expect(nearest([friendly])).toHaveLength(0);
    const plain = { ...container(5), getAppearance: () => ({ hostile: false }) };
    nearest([plain]);
    expect(GameObjectManager.isNearestHostile(plain)).toBe(false);
  });

  it('a hostile 20 away stays in range with the pad', () => {
    setPadInputActive(true);
    expect(nearest([hostile(20)])).toHaveLength(1);
  });
});
