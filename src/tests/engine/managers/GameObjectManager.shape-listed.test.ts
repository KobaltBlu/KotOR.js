/**
 * GetObjectsInShape only returns objects scripts can still reach.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/managers/PartyManager', () => ({
  PartyManager: { party: [] as any[], Player: undefined as any },
}));
jest.mock('@engine/runtime/GameState', () => ({
  GameState: { State: 0, module: undefined as any },
}));
jest.mock('@engine/render/FollowerCamera', () => ({
  FollowerCamera: { setFocusObject: jest.fn(), clearFocusObject: jest.fn() },
}));
jest.mock('@engine/managers/ResolutionManager', () => ({
  ResolutionManager: { addResolution: () => {} },
}));
jest.mock('@engine/pathfinding/visual-los', () => ({
  hasVisualLos: () => true,
}));

import { Vector3 } from '@math';
import { GameObjectManager } from '@engine/managers/GameObjectManager';
import { GameObjectType } from '@core/enums/module/GameObjectType';

const SPHERE = 4;
const CREATURE = 1;

function creature(id: number, flags: Record<string, unknown> = {}){
  return {
    id,
    objectType: GameObjectType.GameObject | GameObjectType.Creature,
    position: new Vector3(id, 0, 0),
    ...flags,
  };
}

describe('GameObjectManager.GetObjectsInShape', () => {
  const prevModule = GameObjectManager.module;
  afterEach(() => { GameObjectManager.module = prevModule; });

  it('skips kept corpses and destroyed objects', () => {
    const alive = creature(1);
    const corpse = creature(2, { isRetainedCorpse: true });
    const destroyed = creature(3, { destroyed: true });
    const serverDestroyed = creature(4, { serverDestroyed: true });
    GameObjectManager.module = {
      area: { creatures: [alive, corpse, destroyed, serverDestroyed] },
    } as any;

    const found = GameObjectManager.GetObjectsInShape(
      SPHERE, 40, { position: new Vector3() } as any, false, CREATURE
    );

    expect(found).toEqual([alive]);
  });
});
