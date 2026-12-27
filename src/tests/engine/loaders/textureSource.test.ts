/**
 * Which file a texture is drawn from when several hold its name.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ERFObject } from '@core/resource/ERFObject';
import { RIMObject } from '@core/resource/RIMObject';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { ERFManager } from '@core/managers/ERFManager';
import { KEYManager } from '@core/managers/KEYManager';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { TPCLoader } from '@engine/loaders/TPCLoader';
import { TextureLoaderState } from '@engine/loaders/TextureLoaderState';

const TPC = ResourceTypes['tpc'], TGA = ResourceTypes['tga'];
const loader = new TPCLoader();
const packs = new Map<string, ERFObject>();
let gameFiles: Record<string, number>;

const erf = (type: number, value: number) => {
  const archive = new ERFObject();
  archive.addResource('wall', type, new Uint8Array([value]));
  return archive;
};
const rim = (type: number): any => Object.assign(Object.create(RIMObject.prototype), {
  resources: [{ resRef: 'wall', resType: type }],
  hasResource: (resRef: string, resType: number) => resRef === 'wall' && resType === type,
  getResourceBuffer: async () => new Uint8Array([30]),
});
const loose = (type: number, value: number) => {
  const file = `Override/wall.${type === TPC ? 'tpc' : 'tga'}`;
  ResourceLoader.registerOverrideFile(type, 'wall', file);
  gameFiles[file] = value;
};
const found = async () => (await loader.findTPC('WALL')).buffer[0];

beforeEach(() => {
  ResourceLoader.InitCache();
  gameFiles = {};
  packs.clear();
  packs.set(TextureLoaderState.packNameForQuality(), erf(TPC, 1));
  jest.spyOn(ERFManager, 'getERF').mockImplementation(async (name: string) => packs.get(name));
  jest.spyOn(GameFileSystem, 'readFile').mockImplementation(async (file: string) => new Uint8Array([gameFiles[file]]) as any);
});

const originalKey = KEYManager.Key;
afterEach(async () => {
  jest.restoreAllMocks();
  KEYManager.Key = originalKey;
  await ResourceLoader.InitModuleCache([]);
  await ResourceLoader.setPatchArchives([]);
  ResourceLoader.OverrideFiles.clear();
});

describe('where a .tpc is read from', () => {
  it('the texture pack, then the module, the patch archive and Override before it', async () => {
    expect(await found()).toBe(1);
    await ResourceLoader.InitModuleCache([erf(TPC, 2)]);
    expect(await found()).toBe(2);
    await ResourceLoader.setPatchArchives([erf(TPC, 3)]);
    expect(await found()).toBe(3);
    loose(TPC, 4);
    expect(await found()).toBe(4);
    expect(await found()).toBe(4);
  });

  it('is an error when there is none', async () => {
    packs.clear();
    await expect(loader.findTPC('wall')).rejects.toThrow();
    expect(await loader.prefersTPC('wall')).toBe(false);
  });
});

describe('.tpc or .tga', () => {
  it('a loose .tga replaces a texture pack\'s .tpc', async () => {
    loose(TGA, 9);
    expect(await loader.prefersTPC('wall')).toBe(false);
  });

  it('the .tpc is used when Override holds both', async () => {
    loose(TGA, 9);
    loose(TPC, 4);
    expect(await loader.prefersTPC('wall')).toBe(true);
  });

  it('a .tga in a .mod does not replace a texture pack\'s .tpc, one in a .rim does', async () => {
    await ResourceLoader.InitModuleCache([erf(TGA, 9)]);
    expect(await loader.prefersTPC('wall')).toBe(true);
    await ResourceLoader.InitModuleCache([rim(TGA)]);
    expect(await loader.prefersTPC('wall')).toBe(false);
  });

  it('a .tga among the game\'s own files comes behind a texture pack', async () => {
    KEYManager.Key = { getFileKey: (_: string, type: number) => type === TGA ? {} : null } as any;
    expect(await loader.prefersTPC('wall')).toBe(true);
    packs.clear();
    expect(await loader.prefersTPC('wall')).toBe(false);
  });
});
