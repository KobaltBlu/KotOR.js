/**
 * Unloading an area (loading a save, changing module) must tear every creature
 * down for good. A dead KeepCorpse creature used to turn into a kept corpse
 * during the unload, stay in the area's creature list, and hang the game.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const goDestroy = jest.fn();
jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: class {} }));
jest.mock('@engine/render/sceneNode', () => ({ isSceneNode: () => false }));
jest.mock('@engine/module/Placeable', () => ({ Placeable: class {} }));
jest.mock('@engine/module/game-object/GameObject', () => ({ GameObject: class { destroy(){ goDestroy.call(this); } } }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/runtime/context', () => ({ getDefaultRuntimeContext: () => ({}) }));
jest.mock('@engine/module/creature/deathExperience', () => ({ applyDeathExperience: jest.fn() }));

import { CorpseCache } from '@engine/module/creature/CorpseCache';
import { CreatureDeathCorpseService } from '@engine/module/creature/CreatureDeathCorpseService';

function deadKeepCorpse(unloading: boolean){
  const area = { corpseCache: new CorpseCache(), unloading };
  const host: any = {
    area,
    destroyed: false,
    isDead: () => true,
    isDestroyable: true,
    bodyBagObjectId: 0,
    keepCorpseOnDestroy: true,
    serverDestroyed: false,
    isRetainedCorpse: false,
    creatureAppearance: { body_bag: 7 },
    animationState: { index: 0 },
    getBodyBagPlaceable: (): any => undefined,
    setOpacity: jest.fn(),
    disposeEndingVisuals: jest.fn(),
    setAnimationState: jest.fn(),
    unlinkFromEncounter: jest.fn(),
    disposeCreatureVisuals: jest.fn(),
    spawnBodyBag: jest.fn(),
  };
  const runtime: any = { remove: jest.fn(), getSWRuleSet: () => ({ bodyBags: { 7: { corpse: 0 } } }) };
  const service = new CreatureDeathCorpseService(host, runtime);
  host.enterRetainedCorpse = () => service.enterRetainedCorpse();
  host.onServerDestroyEvent = () => service.onServerDestroyEvent();
  return { host, area, service };
}

describe('destroying a dead KeepCorpse creature', () => {
  it('keeps the corpse during play', () => {
    goDestroy.mockClear();
    const { host, area, service } = deadKeepCorpse(false);
    service.destroy();
    expect(host.isRetainedCorpse).toBe(true);
    expect(area.corpseCache.retainedShells).toContain(host);
    expect(goDestroy).not.toHaveBeenCalled();
  });

  it('tears the creature down when the area is unloading', () => {
    goDestroy.mockClear();
    const { host, area, service } = deadKeepCorpse(true);
    service.destroy();
    expect(host.isRetainedCorpse).toBe(false);
    expect(host.spawnBodyBag).not.toHaveBeenCalled();
    expect(area.corpseCache.retainedShells).not.toContain(host);
    expect(host.unlinkFromEncounter).toHaveBeenCalledWith(false);
    expect(goDestroy).toHaveBeenCalledTimes(1);
    expect(host.disposeCreatureVisuals).toHaveBeenCalled();
  });

  it('tears down a body that was already a kept corpse', () => {
    goDestroy.mockClear();
    const { host, area, service } = deadKeepCorpse(false);
    service.destroy();
    area.unloading = true;
    service.destroy();
    expect(host.isRetainedCorpse).toBe(false);
    expect(goDestroy).toHaveBeenCalledTimes(1);
  });
});
