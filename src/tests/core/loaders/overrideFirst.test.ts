/**
 * Files in the Override folder come before the module's own, whatever their type.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as path from 'path';
import { ERFObject } from '@core/resource/ERFObject';
import { GameFolderLoader } from '@core/loaders/GameFolderLoader';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { ApplicationProfile } from '@core/utility/ApplicationProfile';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ResourceLoader, ResourceSource } from '@core/loaders/ResourceLoader';
import { TwoDAObject } from '@core/resource/TwoDAObject';
import { LazyTwoDAMap, TwoDAManager } from '@core/managers/TwoDAManager';
import { ResourceTypes } from '@core/resource/ResourceTypes';

const key = ApplicationProfile.GameKey;
let disk: Record<string, number>;

const inOverride = (...parts: string[]) => path.join('Override', ...parts);

beforeEach(() => {
  ResourceLoader.InitCache();
  ResourceLoader.OverrideFiles.clear();
  disk = {};
  jest.spyOn(GameFileSystem, 'readdir').mockImplementation(async (dir: string, options: any = {}) => {
    const files: string[] = [], folders = new Set<string>();
    for(const file of Object.keys(disk)){
      const relative = path.relative(dir, file);
      if(relative.startsWith('..')) continue;
      const [first, ...rest] = relative.split(path.sep);
      if(rest.length) folders.add(path.join(dir, first)); else files.push(file);
    }
    return options.list_dirs ? [...folders] : [...folders, ...files];
  });
  jest.spyOn(GameFileSystem, 'readFile').mockImplementation(async (file: string) => {
    if(!(file in disk)) throw new Error(`no such file: ${file}`);
    return new Uint8Array([disk[file]]) as any;
  });
});

afterEach(async () => {
  jest.restoreAllMocks();
  await ResourceLoader.InitModuleCache([]);
  await ResourceLoader.setPatchArchives([]);
  ResourceLoader.InitCache();
  ResourceLoader.OverrideFiles.clear();
  ApplicationProfile.GameKey = key;
});

const load = async (ext: string, resRef: string) => (await ResourceLoader.loadResource(ResourceTypes[ext], resRef))[0];

describe('Override and the module archives', () => {
  it.each(['are', 'git', 'ifo', 'pth', 'lip', 'lyt', 'vis'])('a loose .%s comes before the module\'s', async (ext) => {
    const archive = new ERFObject();
    archive.addResource('danm13', ResourceTypes[ext], new Uint8Array([1]));
    archive.addResource('other', ResourceTypes[ext], new Uint8Array([2]));
    disk[inOverride(`DANM13.${ext}`)] = 9;
    await GameFolderLoader.loadOverride();
    await ResourceLoader.InitModuleCache([archive]);

    expect(await load(ext, 'danm13')).toBe(9);
    expect(await load(ext, 'danm13')).toBe(9);
    expect(await load(ext, 'other')).toBe(2);
  });

  it('a picture in the patch archive comes before the module\'s', async () => {
    const patch = new ERFObject(), module = new ERFObject();
    patch.addResource('wall', ResourceTypes['tga'], new Uint8Array([5]));
    module.addResource('wall', ResourceTypes['tga'], new Uint8Array([1]));
    await ResourceLoader.setPatchArchives([patch]);
    await ResourceLoader.InitModuleCache([module]);
    expect(await load('tga', 'wall')).toBe(5);
  });
});

describe('an empty file in Override', () => {
  const empty = async (...names: string[]) => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(GameFileSystem, 'readFile').mockResolvedValue(new Uint8Array(0) as any);
    for(const name of names) disk[inOverride(name)] = 0;
    await GameFolderLoader.loadOverride();
    return warn;
  };

  it.each(['git', 'utc', 'tga'])('hides every other .%s', async (ext) => {
    const type = ResourceTypes[ext];
    const patch = new ERFObject(), module = new ERFObject();
    patch.addResource('hidden', type, new Uint8Array([5]));
    module.addResource('hidden', type, new Uint8Array([1]));
    await ResourceLoader.setPatchArchives([patch]);
    await ResourceLoader.InitModuleCache([module]);
    const warn = await empty(`hidden.${ext}`);

    for(let i = 0; i < 2; i++) await expect(load(ext, 'hidden')).rejects.toThrow('not found');
    expect(ResourceLoader.loadCachedResource(type, 'hidden')).toBeNull();
    expect(ResourceLoader.findSource(type, 'hidden')).toBe(ResourceSource.OVERRIDE);
    expect(warn.mock.calls.filter(([text]) => String(text).includes(`hidden.${ext}`))).toHaveLength(1);
  });

  it('hides a table of the game', async () => {
    const table = new TwoDAObject();
    table.columns = ['__rowlabel', 'label'];
    table.rows = { 0: { __index: 0, __rowlabel: '0', label: 'x' } };
    table.RowCount = 1;
    const tables = TwoDAManager.datatables as LazyTwoDAMap;
    tables.setRaw('shown', table.toExportBuffer());
    tables.setRaw('hiddentable', table.toExportBuffer());
    await empty('hiddentable.2da');
    expect(tables.get('shown')?.rows[0].label).toBe('x');
    expect(tables.get('hiddentable')).toBeUndefined();
    tables.clear();
  });
});

describe('folders inside Override', () => {
  beforeEach(() => {
    disk[inOverride('zmod', 'n_guard.utc')] = 1;
    disk[inOverride('zmod', '101per.are')] = 2;
    disk[inOverride('zmod', 'same.utc')] = 3;
    disk[inOverride('Amod', 'same.utc')] = 4;
    disk[inOverride('Amod', 'both.are')] = 5;
    disk[inOverride('Amod', 'deeper', 'far.are')] = 6;
    disk[inOverride('both.are')] = 7;
  });

  it('are searched one level deep in TSL, behind Override itself', async () => {
    ApplicationProfile.GameKey = GameEngineType.TSL;
    await GameFolderLoader.loadOverride();
    expect(ResourceLoader.loadCachedResource(ResourceTypes['utc'], 'n_guard')?.[0]).toBe(1);
    expect(ResourceLoader.loadCachedResource(ResourceTypes['utc'], 'same')?.[0]).toBe(4);
    expect(await load('are', '101per')).toBe(2);
    expect(await load('are', 'both')).toBe(7);
    expect(ResourceLoader.hasOverrideFile(ResourceTypes['are'], 'far')).toBe(false);
  });

  it('are not searched in the first game', async () => {
    ApplicationProfile.GameKey = GameEngineType.KOTOR;
    await GameFolderLoader.loadOverride();
    expect(ResourceLoader.loadCachedResource(ResourceTypes['utc'], 'n_guard')).toBeNull();
    expect(ResourceLoader.hasOverrideFile(ResourceTypes['are'], '101per')).toBe(false);
    expect(await load('are', 'both')).toBe(7);
  });

  it('give their sounds too', async () => {
    ApplicationProfile.GameKey = GameEngineType.TSL;
    disk[inOverride('zmod', 'blip.wav')] = 8;
    await GameFolderLoader.loadOverride();
    jest.spyOn(GameFileSystem, 'exists').mockImplementation(async (file: string) => file in disk);
    expect((await ResourceLoader.searchOverride(ResourceTypes['wav'], 'blip'))?.[0]).toBe(8);
  });
});
