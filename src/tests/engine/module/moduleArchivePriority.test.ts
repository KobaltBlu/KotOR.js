/**
 * Which archives a module loads from, and whose copy of a resource wins.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Module } from '@engine/module/Module';
import { CurrentGame } from '@engine/save/CurrentGame';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { ERFObject } from '@core/resource/ERFObject';
import { RIMObject } from '@core/resource/RIMObject';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { KEYManager } from '@core/managers/KEYManager';
import { CacheScope } from '@core/enums/resource/CacheScope';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import * as multiplayerMods from '@engine/multiplayer/mods/multiplayerMods';

const named = (proto: object, name: string): any => Object.assign(Object.create(proto), { name });

function arrange(over: { saved?: boolean; mod?: boolean }){
  const give = (key: string, archive: any) => jest.spyOn(Module as any, key).mockImplementation(async () => archive);
  jest.spyOn(CurrentGame, 'IsModuleSaved').mockResolvedValue(!!over.saved);
  jest.spyOn(CurrentGame, 'GetModuleRim').mockResolvedValue(named(ERFObject.prototype, 'sav'));
  give('GetModuleMod', over.mod ? named(ERFObject.prototype, 'mod') : undefined);
  give('GetModuleRimA', named(RIMObject.prototype, 'rim'));
  give('GetModuleRimB', named(RIMObject.prototype, 'rim_s'));
  give('GetModuleLips', named(ERFObject.prototype, 'lips'));
  give('GetModuleLipsLoc', named(ERFObject.prototype, 'loc'));
  give('GetModuleDLG', named(ERFObject.prototype, 'dlg'));
}
const archives = async () => (await Module.GetModuleArchives('danm13')).map((archive: any) => archive.name);

describe('module archives', () => {
  const key = GameState.GameKey;
  beforeEach(() => { GameState.GameKey = GameEngineType.KOTOR; });
  afterEach(() => { jest.restoreAllMocks(); GameState.GameKey = key; });

  it('come from the .rim files when there is no .mod', async () => {
    arrange({});
    expect(await archives()).toEqual(['rim', 'rim_s', 'loc', 'lips']);
    GameState.GameKey = GameEngineType.TSL;
    expect(await archives()).toEqual(['rim', 'rim_s', 'dlg', 'loc', 'lips']);
  });

  it('come from the .rim files when the .mod is looked for on disk and is not there', async () => {
    arrange({});
    (Module.GetModuleMod as any).mockRestore();
    const missing = Object.assign(new Error('no such file'), { code: 'ENOENT' });
    const open = jest.spyOn(GameFileSystem, 'open').mockRejectedValue(missing);
    expect(await archives()).toEqual(['rim', 'rim_s', 'loc', 'lips']);
    expect(open.mock.calls.map((call) => String(call[0]).replace(/\\/g, '/'))).toEqual(['modules/danm13.mod']);
  });

  it('come from the .mod alone when there is one, in both games', async () => {
    arrange({ mod: true });
    expect(await archives()).toEqual(['mod', 'loc', 'lips']);
    GameState.GameKey = GameEngineType.TSL;
    expect(await archives()).toEqual(['mod', 'loc', 'lips']);
  });

  it('put the saved state before a .mod but behind a _s.rim', async () => {
    arrange({ saved: true });
    expect(await archives()).toEqual(['rim_s', 'sav', 'loc', 'lips']);
    arrange({ saved: true, mod: true });
    expect(await archives()).toEqual(['sav', 'mod', 'loc', 'lips']);
  });

  it('come behind the multiplayer mods in a game for more, wherever the module is from', async () => {
    const mods = [named(ERFObject.prototype, 'own_mp'), named(ERFObject.prototype, 'global_mp')];
    jest.spyOn(multiplayerMods, 'multiplayerArchives').mockResolvedValue(mods);
    arrange({});
    expect(await archives()).toEqual(['own_mp', 'global_mp', 'rim', 'rim_s', 'loc', 'lips']);
    arrange({ saved: true });
    expect(await archives()).toEqual(['own_mp', 'global_mp', 'rim_s', 'sav', 'loc', 'lips']);
    arrange({ saved: true, mod: true });
    expect(await archives()).toEqual(['own_mp', 'global_mp', 'sav', 'mod', 'loc', 'lips']);
  });

  it("keep the first archive's copy, however slowly it reads", async () => {
    const archive = (text: string, delayMs: number): any => ({
      resources: [{ resRef: 'M13AA', resType: ResourceTypes.git }],
      getResourceBuffer: () => new Promise((resolve) => setTimeout(() => resolve(new TextEncoder().encode(text)), delayMs)),
    });
    const cached = () => new TextDecoder().decode(
      ResourceLoader.CacheScopes[CacheScope.MODULE].get(ResourceTypes.git)!.get('m13aa'));
    const first = (delayMs: number) => Object.setPrototypeOf(archive('first', delayMs), RIMObject.prototype);
    const second = (delayMs: number) => Object.setPrototypeOf(archive('second', delayMs), RIMObject.prototype);
    ResourceLoader.InitCache?.();
    await ResourceLoader.InitModuleCache([first(20), second(0)]);
    expect(cached()).toBe('first');
    await ResourceLoader.InitModuleCache([first(0), second(20)]);
    expect(cached()).toBe('first');
  });
});

describe("a module's .hak", () => {
  const { git, tga, utc, ncs } = ResourceTypes;
  const fill = (archive: any, files: [string, number][], content: string) => {
    for(const [resRef, type] of files) archive.addResource(resRef, type, new TextEncoder().encode(content));
    return archive;
  };
  const erf = (path: string, files: [string, number][]) => fill(Object.assign(new ERFObject(), { resource_path: path }), files, path);
  const rim = (files: [string, number][]) => {
    const archive = new RIMObject(new Uint8Array());
    const resources = files.map(([resRef, resType]) => ({ resRef, resType }));
    return Object.assign(archive, {
      resources, getResourceBuffer: async () => new TextEncoder().encode('rim'),
      hasResource: (resRef: string, type: number) => resources.some((r) => r.resRef === resRef && r.resType === type),
    });
  };
  const found = async (type: number, resRef: string) => {
    const data = await ResourceLoader.loadResource(type, resRef).catch((): undefined => undefined);
    return data && new TextDecoder().decode(data);
  };
  const everything: [string, number][] = [['m13aa', git], ['guard', utc], ['wall', tga], ['door', ncs]];
  let key: any;

  beforeEach(() => {
    ResourceLoader.InitCache();
    ResourceLoader.clearCache();
    Module.openHaks = [];
    key = KEYManager.Key;
    KEYManager.Key = { getFileKey: (): undefined => undefined } as any;
  });
  afterEach(async () => {
    jest.restoreAllMocks();
    await ResourceLoader.InitModuleCache([]);
    Module.openHaks = [];
    KEYManager.Key = key;
  });
  const open = async (name: string, files: [string, number][], archives: any[]) => {
    jest.spyOn(Module, 'GetModuleHak').mockResolvedValue(erf(name, files));
    await Module.openHak(name, archives);
  };

  it("replaces the module's files, but not what the area is built from while it loads", async () => {
    await open('hak', [...everything, ['extra', utc]], [erf('mod', everything)]);
    expect(await found(tga, 'wall')).toBe('hak');
    expect(await found(ncs, 'door')).toBe('hak');
    expect(await found(git, 'm13aa')).toBe('mod');
    expect(await found(utc, 'guard')).toBe('mod');
    expect(await found(utc, 'extra')).toBeUndefined();

    ResourceLoader.releaseHeldFiles();
    expect(await found(utc, 'guard')).toBe('hak');
    expect(await found(utc, 'extra')).toBe('hak');
    expect(await found(git, 'm13aa')).toBe('hak');
  });

  it('comes behind the .rim files', async () => {
    await open('hak', everything, [rim([['wall', tga]]), erf('sav', everything)]);
    ResourceLoader.releaseHeldFiles();
    expect(await found(tga, 'wall')).toBe('rim');
    expect(await found(utc, 'guard')).toBe('hak');
  });

  it('comes behind the multiplayer mods', async () => {
    const mods = erf('own_mp', [['door', ncs]]);
    jest.spyOn(multiplayerMods, 'isModArchive').mockImplementation((archive) => archive === mods);
    await open('hak', everything, [mods, rim([['wall', tga]]), erf('sav', everything)]);
    ResourceLoader.releaseHeldFiles();
    expect(await found(ncs, 'door')).toBe('own_mp');
    expect(await found(tga, 'wall')).toBe('rim');
    expect(await found(utc, 'guard')).toBe('hak');
  });

  it('lets multiplayer mods in while the module still loads, and keeps them first after', async () => {
    await open('hak', everything, [erf('mod', everything)]);
    await ResourceLoader.AddModuleArchives([erf('own_mp', [['door', ncs]]), erf('global_mp', [['door', ncs], ['guard', utc]])]);
    expect(await found(ncs, 'door')).toBe('own_mp');
    ResourceLoader.releaseHeldFiles();
    expect(await found(ncs, 'door')).toBe('own_mp');
    expect(await found(utc, 'guard')).toBe('global_mp');
    expect(await found(git, 'm13aa')).toBe('hak');
  });

  it('stays open behind the files of later modules', async () => {
    await open('hak', [...everything, ['extra', utc]], [erf('mod', everything)]);
    await ResourceLoader.InitModuleCache([erf('next', everything), ...Module.openHaks]);
    expect(await found(tga, 'wall')).toBe('next');
    expect(await found(utc, 'extra')).toBe('hak');

    await open('HAK', [...everything, ['extra', utc]], [erf('next', everything)]);
    expect(Module.openHaks).toHaveLength(1);
    expect(await found(tga, 'wall')).toBe('next');
    expect(await found(utc, 'extra')).toBe('HAK');
  });
});
