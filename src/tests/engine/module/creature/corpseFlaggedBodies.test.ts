/**
 * Bodies whose bodybag.2da row is a corpse (krayt dragon, rancor) stay where
 * they fell. Their bag is an empty model that only holds the loot, and the
 * three-body corpse ring never evicts them.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/render/gpu/GpuOdysseyModel', () => ({ GpuOdysseyModel: class {} }));
jest.mock('@engine/render/sceneNode', () => ({ isSceneNode: () => false }));
jest.mock('@engine/module/Placeable', () => ({ Placeable: class {} }));
jest.mock('@engine/module/game-object/GameObject', () => ({ GameObject: class {} }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/runtime/context', () => ({ getDefaultRuntimeContext: () => ({}) }));
jest.mock('@engine/module/creature/deathExperience', () => ({ applyDeathExperience: jest.fn() }));

import { CorpseCache } from '@engine/module/creature/CorpseCache';
import { CreatureDeathCorpseService } from '@engine/module/creature/CreatureDeathCorpseService';
import { GameState } from '@engine/runtime/GameState';

function body(id: number){
  return {
    id,
    destroyed: false,
    getBodyBagPlaceable: (): any => undefined,
    beginRetainedCorpseFadeOut: jest.fn(),
    disposeRetainedCorpse: jest.fn(),
  } as any;
}

describe('CorpseCache kept bodies', () => {
  it('never evicts a kept body when the ring overflows', () => {
    const cache = new CorpseCache();
    const krayt = body(1);
    cache.keep(krayt);
    const ring = [body(2), body(3), body(4), body(5)];
    ring.forEach(b => cache.add(b));

    expect(krayt.beginRetainedCorpseFadeOut).not.toHaveBeenCalled();
    expect(ring[0].beginRetainedCorpseFadeOut).toHaveBeenCalled();
    expect(cache.size).toBe(3);
    expect(cache.has(krayt)).toBe(true);
    expect(cache.hasSourceCreatureId(1)).toBe(true);
  });

  it('leaves a body it lets go of for a second before it fades', () => {
    const cache = new CorpseCache();
    const bodies = [1, 2, 3, 4].map((id) => body(id));
    bodies.forEach((one) => cache.add(one));
    expect(bodies[0].beginRetainedCorpseFadeOut).toHaveBeenCalledWith(2, 1);

    const host: any = { isRetainedCorpse: true, equipment: {}, setOpacity: jest.fn(), updateAnimationState: jest.fn(),
      getBodyBagPlaceable: (): undefined => undefined, disposeRetainedCorpse: jest.fn() };
    const service = new CreatureDeathCorpseService(host, {} as any);
    service.beginRetainedCorpseFadeOut(2, 1);
    for(const step of [0.5, 0.5, 1, 1]) service.updateRetainedCorpse(step);
    expect(host.setOpacity.mock.calls.map(([opacity]: number[]) => opacity)).toEqual([1, 1, 0.5, 0, 0]);
    expect(host.disposeRetainedCorpse).toHaveBeenCalledWith(false);
  });

  it('disposes kept bodies when the area unloads', () => {
    const cache = new CorpseCache();
    const krayt = body(1);
    cache.keep(krayt);
    cache.clear();
    expect(krayt.disposeRetainedCorpse).toHaveBeenCalledWith(false);
    expect(cache.has(krayt)).toBe(false);
  });
});

function deadCreature(bagIsCorpse: boolean){
  const area = { corpseCache: new CorpseCache() };
  const bag = { isCorpse: bagIsCorpse, setBodyBagVisible: jest.fn() };
  const host: any = {
    area,
    isDead: () => true,
    isDestroyable: true,
    bodyBagObjectId: 9,
    keepCorpseOnDestroy: true,
    serverDestroyed: false,
    isRetainedCorpse: false,
    creatureAppearance: { body_bag: bagIsCorpse ? 9 : 7 },
    animationState: { index: 0 },
    getBodyBagPlaceable: () => bag,
    setOpacity: jest.fn(),
    disposeEndingVisuals: jest.fn(),
    setAnimationState: jest.fn(),
  };
  const runtime: any = {
    remove: jest.fn(),
    getSWRuleSet: () => ({ bodyBags: { 7: { corpse: 0 }, 9: { corpse: 1 } } }),
  };
  const service = new CreatureDeathCorpseService(host, runtime);
  host.spawnBodyBag = jest.fn();
  host.enterRetainedCorpse = () => service.enterRetainedCorpse();
  return { host, bag, area, service };
}

describe('KeepCorpse with a corpse-flagged bag', () => {
  it('keeps the body outside the ring and leaves the bag visible', () => {
    const { host, bag, area, service } = deadCreature(true);
    service.onServerDestroyEvent();

    expect(host.isRetainedCorpse).toBe(true);
    expect(area.corpseCache.keptBodies).toContain(host);
    expect(area.corpseCache.size).toBe(0);
    expect(bag.setBodyBagVisible).not.toHaveBeenCalledWith(false);
  });

  it('lets go of its weapons, whether they can be looted or not', () => {
    const { host, service } = deadCreature(false);
    const [blaster, saber] = [{ model: {} }, { model: {} }];
    host.bodyBagObjectId = undefined;
    host.equipment = { RIGHTHAND: blaster, LEFTHAND: saber };
    host.model = { detachFromHook: jest.fn() };
    service.onServerDestroyEvent();
    expect(host.model.detachFromHook.mock.calls).toEqual([[blaster.model], [saber.model]]);
  });

  // The body stays, so waiting for it to go would leave a paused talk open for good.
  it.each([true, false])('closes the conversation it owned at once (body kept: %s)', (kept) => {
    const { host, service } = deadCreature(false);
    host.keepCorpseOnDestroy = kept;
    const onObjectDestroyed = jest.fn();
    (GameState as any).CutsceneManager = { onObjectDestroyed };
    try {
      service.onServerDestroyEvent();
    } finally { delete (GameState as any).CutsceneManager; }
    expect(onObjectDestroyed).toHaveBeenCalledWith(host);
  });

  it('puts an ordinary body in the ring and hides its bag behind it', () => {
    const { host, bag, area, service } = deadCreature(false);
    service.onServerDestroyEvent();

    expect(host.isRetainedCorpse).toBe(true);
    expect(area.corpseCache.retainedShells).toContain(host);
    expect(bag.setBodyBagVisible).toHaveBeenCalledWith(false);
  });
});
