/**
 * patch.erf replaces the shipped files; the Override folder still wins.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import * as path from 'path';
import { ERFObject } from '@core/resource/ERFObject';
import { GameFolderLoader } from '@core/loaders/GameFolderLoader';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { ApplicationProfile } from '@core/utility/ApplicationProfile';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { CacheScope } from '@core/enums/resource/CacheScope';

const TWODA = ResourceTypes['2da'];
const archive = (files: Record<string, number>): any => ({
  keyList: Object.keys(files).map((resRef) => ({ resRef, resType: TWODA })),
  getResourceBufferByResRef: async (resRef: string) => new Uint8Array([files[resRef]]),
});

afterEach(async () => {
  await ResourceLoader.setPatchArchives([]);
  ResourceLoader.OverrideFiles.clear();
  ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(TWODA)?.clear();
  ResourceLoader.CacheScopes[CacheScope.GLOBAL].get(TWODA)?.clear();
});

describe('patch archive', () => {
  it('comes before the shipped files', async () => {
    ResourceLoader.InitCache();
    ResourceLoader.CacheScopes[CacheScope.GLOBAL].get(TWODA).set('skills', new Uint8Array([1]));
    await ResourceLoader.setPatchArchives([archive({ skills: 2 })]);
    expect(await ResourceLoader.loadResource(TWODA, 'skills')).toEqual(new Uint8Array([2]));
  });

  it('comes after the Override folder', async () => {
    ResourceLoader.InitCache();
    await ResourceLoader.setPatchArchives([archive({ skills: 2 })]);
    ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(TWODA).set('skills', new Uint8Array([3]));
    expect(await ResourceLoader.loadResource(TWODA, 'skills')).toEqual(new Uint8Array([3]));
    ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(TWODA).clear();
    ResourceLoader.OverrideFiles.set(TWODA, new Map([['skills', 'Override/skills.2da']]));
    expect(ResourceLoader.getPatchFile(TWODA, 'skills')).toBeUndefined();
  });

  it('takes the first archive that holds a file', async () => {
    ResourceLoader.InitCache();
    await ResourceLoader.setPatchArchives([archive({ skills: 2 }), archive({ skills: 4, feat: 5 })]);
    expect(await ResourceLoader.loadResource(TWODA, 'skills')).toEqual(new Uint8Array([2]));
    expect(await ResourceLoader.loadResource(TWODA, 'feat')).toEqual(new Uint8Array([5]));
  });

  it('reads pictures when asked for, behind a loose Override file', async () => {
    ResourceLoader.InitCache();
    const erf = new ERFObject();
    erf.addResource('wall', ResourceTypes['tga'], new Uint8Array([7]));
    await ResourceLoader.setPatchArchives([erf]);
    expect(ResourceLoader.getPatchFile(ResourceTypes['tga'], 'wall')).toBeUndefined();
    expect(await ResourceLoader.loadResource(ResourceTypes['tga'], 'WALL')).toEqual(new Uint8Array([7]));
    ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(ResourceTypes['tga']).set('wall', new Uint8Array([8]));
    expect(await ResourceLoader.loadResource(ResourceTypes['tga'], 'wall')).toEqual(new Uint8Array([8]));
    ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(ResourceTypes['tga']).clear();
  });

  it('includes Override/textures.erf in the first game only', async () => {
    const exists = jest.spyOn(GameFileSystem, 'exists').mockResolvedValue(true);
    jest.spyOn(ERFObject.prototype, 'load').mockImplementation(async function(this: ERFObject){ return this; });
    const key = ApplicationProfile.GameKey;
    try{
      ApplicationProfile.GameKey = GameEngineType.KOTOR;
      await GameFolderLoader.loadPatch();
      expect(ResourceLoader.PatchArchives.map((erf) => erf.resource_path)).toEqual(['patch.erf', path.join('Override', 'textures.erf')]);
      ApplicationProfile.GameKey = GameEngineType.TSL;
      await GameFolderLoader.loadPatch();
      expect(ResourceLoader.PatchArchives.map((erf) => erf.resource_path)).toEqual(['patch.erf']);
      exists.mockResolvedValue(false);
      await GameFolderLoader.loadPatch();
      expect(ResourceLoader.PatchArchives).toEqual([]);
    }finally{
      ApplicationProfile.GameKey = key;
      jest.restoreAllMocks();
    }
  });
});
