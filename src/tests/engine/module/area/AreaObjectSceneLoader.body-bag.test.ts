/**
 * Saved body bags hidden behind a kept corpse come back visible when the
 * corpse is not restored with the area.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/pathfinding/static-blocker-grid', () => ({
  invalidateStaticBlockerGrid: jest.fn(),
}));
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: class {} }));
jest.mock('@engine/loaders/MDLLoader', () => ({ MDLLoader: { loader: { prefetch: jest.fn() } } }));
jest.mock('@engine/odyssey/OdysseyWalkMesh', () => ({ OdysseyWalkMesh: class {} }));
jest.mock('@engine/module/area/AreaRoom', () => ({ AreaRoom: class {} }));
jest.mock('@engine/module/area/AreaLoadContext', () => ({
  getDefaultAreaLoadContext: () => { throw new Error('pass a context'); },
}));

import { AreaObjectSceneLoader } from '@engine/module/area/AreaObjectSceneLoader';

function placeable(flags: { isBodyBag: boolean; isBodyBagVisible: boolean; sourceCreatureId?: number }){
  const plc: any = {
    ...flags,
    sourceCreatureId: flags.sourceCreatureId ?? 0,
    container: {},
    position: { set: jest.fn() },
    rotation: { set: jest.fn() },
    load: jest.fn(),
    getX: () => 0, getY: () => 0, getZ: () => 0, getBearing: () => 0,
    loadModel: jest.fn(async () => ({ name: 'bag' })),
    loadWalkmesh: jest.fn(async () => undefined),
    computeBoundingBox: jest.fn(),
    getCurrentRoom: jest.fn(),
    markCollisionBoundsDirty: jest.fn(),
    setBodyBagVisible: jest.fn((v: boolean) => { plc.isBodyBagVisible = v; }),
  };
  return plc;
}

async function load(placeables: any[], shellIds: number[] = []){
  const area: any = {
    placeables,
    corpseCache: { hasSourceCreatureId: (id: number) => !!id && shellIds.includes(id) },
  };
  const context: any = { getSceneGroups: () => ({ placeables: { add: jest.fn() } }) };
  await AreaObjectSceneLoader.loadPlaceables(area, context);
}

describe('AreaObjectSceneLoader.loadPlaceables body bags', () => {
  it('shows a hidden bag whose corpse is gone', async () => {
    const bag = placeable({ isBodyBag: true, isBodyBagVisible: false });
    await load([bag]);
    expect(bag.setBodyBagVisible).toHaveBeenCalledWith(true);
    expect(bag.isBodyBagVisible).toBe(true);
  });

  it('keeps a bag hidden while its corpse is still there', async () => {
    const bag = placeable({ isBodyBag: true, isBodyBagVisible: false, sourceCreatureId: 77 });
    await load([bag], [77]);
    expect(bag.setBodyBagVisible).not.toHaveBeenCalled();
    expect(bag.isBodyBagVisible).toBe(false);
  });

  it('leaves visible bags and other placeables alone', async () => {
    const shown = placeable({ isBodyBag: true, isBodyBagVisible: true });
    const chest = placeable({ isBodyBag: false, isBodyBagVisible: false });
    await load([shown, chest]);
    expect(shown.setBodyBagVisible).not.toHaveBeenCalled();
    expect(chest.setBodyBagVisible).not.toHaveBeenCalled();
  });
});
