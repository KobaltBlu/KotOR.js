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
import { TPCObject } from '@core/resource/TPCObject';
import { TPCLoader } from '@engine/loaders/TPCLoader';
import { TextureLoaderState } from '@engine/loaders/TextureLoaderState';

const TPC = ResourceTypes['tpc'], TGA = ResourceTypes['tga'], DDS = ResourceTypes['dds'], FOUR_PC = ResourceTypes['4pc'];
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

describe('whether there is a texture', () => {
  it('counts the texture packs, module files and Override', async () => {
    KEYManager.Key = { getFileKey: (): undefined => undefined } as any;
    expect(await loader.hasTexture('WALL')).toBe(true);
    packs.clear();
    expect(await loader.hasTexture('wall')).toBe(false);
    await ResourceLoader.InitModuleCache([erf(TGA, 2)]);
    expect(await loader.hasTexture('wall')).toBe(true);
    await ResourceLoader.InitModuleCache([]);
    loose(TGA, 3);
    expect(await loader.hasTexture('wall')).toBe(true);
  });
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

describe('.dds and .4pc', () => {
  const header = (width: number, height: number, rest: number) => {
    const bytes = new Uint8Array(rest);
    new DataView(bytes.buffer).setUint32(0, width, true);
    new DataView(bytes.buffer).setUint32(4, height, true);
    return bytes;
  };
  /** 4x4 DXT1 with all three levels, eight bytes each. */
  const dds = () => {
    const bytes = header(4, 4, 20 + 24);
    bytes[8] = 3;
    bytes.set([1, 2, 3, 4, 5, 6, 7, 8], 20);
    return bytes;
  };
  const fourPC = () => {
    const bytes = header(1, 1, 16 + 2);
    bytes.set([0x34, 0x12], 16);
    return bytes;
  };
  const put = (type: number, bytes: Uint8Array) => {
    const archive = new ERFObject();
    archive.addResource('wall', type, bytes);
    return archive;
  };
  const picture = async () => {
    const found = await loader.findPicture('wall');
    return new TPCObject({ filename: 'wall', file: found.buffer, pack: found.pack });
  };

  it('a .dds in a module comes behind the .tpc there, before a .4pc and a .tga', async () => {
    packs.clear();
    await ResourceLoader.InitModuleCache([put(DDS, dds()), put(FOUR_PC, fourPC()), put(TGA, new Uint8Array([9]))]);
    expect(await loader.prefersTPC('wall')).toBe(true);
    const tpc = await picture();
    expect(tpc.header).toMatchObject({ width: 4, height: 4, mipMapCount: 3, compressed: true, hasAlpha: false });
    expect([...tpc.file.slice(128, 136)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);

    await ResourceLoader.InitModuleCache([put(DDS, dds()), erf(TPC, 2)]);
    expect((await loader.findPicture('wall')).buffer[0]).toBe(2);
  });

  it('a .4pc has four bits for each of red, green, blue and alpha', async () => {
    packs.clear();
    await ResourceLoader.InitModuleCache([put(FOUR_PC, fourPC()), put(TGA, new Uint8Array([9]))]);
    const tpc = await picture();
    expect(tpc.header).toMatchObject({ width: 1, height: 1, compressed: false });
    expect([...tpc.file.slice(128, 132)]).toEqual([0x11, 0x22, 0x33, 0x44]);
  });

  it('a .dds is passed over for a texture with frames', async () => {
    packs.clear();
    const txi = new TextEncoder().encode('proceduretype cycle\nnumx 2\nnumy 2\n');
    await ResourceLoader.InitModuleCache([put(DDS, dds()), put(TGA, new Uint8Array([9])), put(ResourceTypes['txi'], txi)]);
    expect(await loader.prefersTPC('wall')).toBe(false);
  });
});
