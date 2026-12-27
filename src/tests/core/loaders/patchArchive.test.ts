/**
 * patch.erf replaces the shipped files; the Override folder still wins.
 * @jest-environment node
 */
import { afterEach, describe, expect, it } from '@jest/globals';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { CacheScope } from '@core/enums/resource/CacheScope';

const TWODA = ResourceTypes['2da'];
const archive = (files: Record<string, number>): any => ({
  keyList: Object.keys(files).map((resRef) => ({ resRef, resType: TWODA })),
  getResourceBufferByResRef: async (resRef: string) => new Uint8Array([files[resRef]]),
});

afterEach(async () => {
  await ResourceLoader.setPatchArchive(undefined);
  ResourceLoader.OverrideFiles.clear();
  ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(TWODA)?.clear();
  ResourceLoader.CacheScopes[CacheScope.GLOBAL].get(TWODA)?.clear();
});

describe('patch archive', () => {
  it('comes before the shipped files', async () => {
    ResourceLoader.InitCache();
    ResourceLoader.CacheScopes[CacheScope.GLOBAL].get(TWODA).set('skills', new Uint8Array([1]));
    await ResourceLoader.setPatchArchive(archive({ skills: 2 }));
    expect(await ResourceLoader.loadResource(TWODA, 'skills')).toEqual(new Uint8Array([2]));
  });

  it('comes after the Override folder', async () => {
    ResourceLoader.InitCache();
    await ResourceLoader.setPatchArchive(archive({ skills: 2 }));
    ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(TWODA).set('skills', new Uint8Array([3]));
    expect(await ResourceLoader.loadResource(TWODA, 'skills')).toEqual(new Uint8Array([3]));
    ResourceLoader.CacheScopes[CacheScope.OVERRIDE].get(TWODA).clear();
    ResourceLoader.OverrideFiles.set(TWODA, new Map([['skills', 'Override/skills.2da']]));
    expect(ResourceLoader.getPatchFile(TWODA, 'skills')).toBeUndefined();
  });
});
