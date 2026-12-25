/**
 * A creature's spawn script runs once: the area file remembers that it has.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/module/game-object/GameObject', () => ({ GameObject: class {} }));
jest.mock('@engine/module/area/AreaLoadContext', () => ({ getDefaultAreaLoadContext: () => ({}) }));

import { GameObject } from '@engine/module/game-object/GameObject';
import { AreaInitPipeline } from '@engine/module/area/AreaInitPipeline';

function creature(spawnScriptFired?: boolean): any {
  return Object.assign(new (GameObject as any)(), { spawnScriptFired, onSpawn: jest.fn() });
}

async function enter(creatures: any[], party: any[], runSpawnScripts: boolean){
  const area: any = { creatures };
  for(const list of ['items', 'doors', 'triggers', 'encounters', 'waypoints', 'sounds', 'placeables', 'stores', 'areaOfEffects']) area[list] = [];
  await AreaInitPipeline.initAreaObjects(area, runSpawnScripts, { getPartyManager: () => ({ party }) } as any);
}

beforeEach(() => {
  jest.spyOn(AreaInitPipeline, 'runStartScripts').mockImplementation(async () => {});
});

describe('entering an area', () => {
  it('spawns creatures that never spawned and skips those that did', async () => {
    const fresh = creature(), unspawned = creature(false), spawned = creature(true), companion = creature(true);
    await enter([fresh, unspawned, spawned], [companion], true);
    expect(fresh.onSpawn).toHaveBeenCalledWith(true);
    expect(unspawned.onSpawn).toHaveBeenCalledWith(true);
    expect(spawned.onSpawn).toHaveBeenCalledWith(false);
    expect(companion.onSpawn).toHaveBeenCalledWith(true);
  });

  it('from a save, only spawns a creature saved before it had spawned', async () => {
    const unknown = creature(), unspawned = creature(false), spawned = creature(true);
    await enter([unknown, unspawned, spawned], [], false);
    expect(unknown.onSpawn).toHaveBeenCalledWith(false);
    expect(unspawned.onSpawn).toHaveBeenCalledWith(true);
    expect(spawned.onSpawn).toHaveBeenCalledWith(false);
  });
});
