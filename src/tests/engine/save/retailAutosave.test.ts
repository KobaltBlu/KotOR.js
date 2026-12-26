/**
 * Autosave and quick save follow the game:
 * - DoSinglePlayerAutoSave only asks for a save; a later tick writes a normal
 *   save (screenshot, no pifo) once the leader is in a ready area. TSL also
 *   needs a party member above 1 HP.
 * - The module-enter PC autosave takes no screenshot: its NFO names the load
 *   screen (SCREENSHOT) and sets PCAUTOSAVE, and it carries pifo.ifo.
 * - A slot folder is emptied before it is written, so the two autosave kinds
 *   never mix files in `000001 - AUTOSAVE`.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const named = (name: string) => Object.assign(new Error(name), { name });

jest.mock('@core/filesystem/GameFileSystem', () => {
  const actual = jest.requireActual('@core/filesystem/GameFileSystem') as any;
  return {
    ...actual,
    GameFileSystem: {
      exists: jest.fn(async () => true),
      mkdir: jest.fn(async () => true),
      readdir: jest.fn(async () => [] as string[]),
      unlink: jest.fn(async () => true),
      readFile: jest.fn(async () => { throw named('NotFoundError'); }),
    },
  };
});

import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { SaveGame } from '@engine/save/SaveGame';
import { ModuleSaveTable } from '@engine/save/ModuleSaveTable';
import { CurrentGame } from '@engine/save/CurrentGame';
import { SaveLoadAudit } from '@engine/save/SaveLoadAudit';
import { GameplayCapture } from '@engine/render/GameplayCapture';
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';
import { GFFObject } from '@core/resource/GFFObject';
import { TextureLoader } from '@engine/loaders';

const member = (hp: number) => ({ getHP: () => hp, area: {}, getPortraitResRef: () => 'po_p', getName: () => 'Exile' });

let G: any;
beforeEach(() => {
  G = GameState as any;
  G.GameKey = GameEngineType.TSL;
  G.module = { area: {}, filename: '001ebo', save: jest.fn(async () => undefined) };
  G.PartyManager = { party: [member(30)], Export: jest.fn(async () => undefined), StoryHints: [], CheatUsed: false, GameplayHint: 0, StoryHint: 0, Player: member(30), GetPlayerName: () => 'Exile' };
  G.isLoadingSave = false;
  G.loadingModule = false;
  ModuleLoadCoordinator.skipAutoSave = false;
  ModuleSaveTable.autoSaveRequested = false;
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { jest.restoreAllMocks(); (GameFileSystem.unlink as jest.Mock).mockClear(); });

describe('DoSinglePlayerAutoSave', () => {
  it('only asks; the game loop writes it once the leader is in an area', async () => {
    const write = jest.spyOn(SaveGame, 'WriteAutoSave').mockResolvedValue(undefined);
    await SaveGame.AutoSave();
    expect(write).not.toHaveBeenCalled();

    G.PartyManager.party = [{ ...member(30), area: undefined }];
    expect(ModuleSaveTable.processAutoSaveRequest()).toBe(false);
    expect(ModuleSaveTable.autoSaveRequested).toBe(true);

    G.PartyManager.party = [member(30)];
    expect(ModuleSaveTable.processAutoSaveRequest()).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    expect(ModuleSaveTable.autoSaveRequested).toBe(false);
  });

  it('waits while a module or save is loading', async () => {
    jest.spyOn(SaveGame, 'WriteAutoSave').mockResolvedValue(undefined);
    await SaveGame.AutoSave();
    G.loadingModule = true;
    expect(ModuleSaveTable.processAutoSaveRequest()).toBe(false);
    expect(ModuleSaveTable.autoSaveRequested).toBe(true);
  });

  it('TSL drops the request when nobody in the party is above 1 HP', async () => {
    const write = jest.spyOn(SaveGame, 'WriteAutoSave').mockResolvedValue(undefined);
    G.PartyManager.party = [member(1), member(0)];
    await SaveGame.AutoSave();
    expect(ModuleSaveTable.processAutoSaveRequest()).toBe(false);
    expect(write).not.toHaveBeenCalled();
    expect(ModuleSaveTable.autoSaveRequested).toBe(false);
  });

  it('K1 has no HP rule', async () => {
    const write = jest.spyOn(SaveGame, 'WriteAutoSave').mockResolvedValue(undefined);
    G.GameKey = GameEngineType.KOTOR;
    G.PartyManager.party = [member(1)];
    await SaveGame.AutoSave();
    expect(ModuleSaveTable.processAutoSaveRequest()).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('writes a normal save, not a PC autosave', async () => {
    const writer = jest.spyOn(SaveGame, 'writeSaveFolder').mockResolvedValue(undefined);
    await SaveGame.WriteAutoSave();
    expect(writer).toHaveBeenCalledWith(expect.stringMatching(/000001 - AUTOSAVE$/), '000001 - AUTOSAVE', '', 1, true);
  });
});

describe('writeSaveFolder', () => {
  function stubExports(){
    jest.spyOn(CurrentGame, 'ExportToSaveFolder').mockResolvedValue(undefined);
    jest.spyOn(SaveGame, 'ExportGlobalVars').mockResolvedValue(undefined);
    jest.spyOn(SaveLoadAudit, 'logExportSnapshot').mockImplementation(() => {});
    return {
      nfo: jest.spyOn(SaveGame, 'ExportSaveNFO').mockResolvedValue(undefined),
      pifo: jest.spyOn(SaveGame, 'ExportPIFO').mockResolvedValue(undefined),
      shot: jest.spyOn(GameplayCapture, 'GetScreenShot').mockResolvedValue({ export: jest.fn(async () => undefined) } as any),
    };
  }

  it('the PC autosave empties the slot, writes pifo and takes no screenshot', async () => {
    (GameFileSystem.readdir as any).mockResolvedValueOnce(['Saves/000001 - AUTOSAVE/Screen.tga', 'Saves/000001 - AUTOSAVE/savenfo.res']);
    const { nfo, pifo, shot } = stubExports();
    const transition = { waypoint: 'From_001ebo', movies: [] as string[] };
    await SaveGame.writeSaveFolder('Saves/000001 - AUTOSAVE', '000001 - AUTOSAVE', '', 1, false, '002ebo', transition);
    expect((GameFileSystem.unlink as jest.Mock).mock.calls.map(c => c[0])).toEqual(['Saves/000001 - AUTOSAVE/Screen.tga', 'Saves/000001 - AUTOSAVE/savenfo.res']);
    expect(nfo).toHaveBeenCalledWith('Saves/000001 - AUTOSAVE', '', 1, transition, '002ebo');
    expect(pifo).toHaveBeenCalledTimes(1);
    expect(shot).not.toHaveBeenCalled();
    // The module being left was stored on the way out, and may since have been dropped.
    expect(G.module.save).not.toHaveBeenCalled();
  });

  it('a normal save takes a screenshot and has no pifo', async () => {
    (GameFileSystem.readdir as any).mockResolvedValueOnce(['Saves/000001 - AUTOSAVE/pifo.ifo']);
    const { nfo, pifo, shot } = stubExports();
    await SaveGame.writeSaveFolder('Saves/000001 - AUTOSAVE', '000001 - AUTOSAVE', '', 1, false);
    expect(GameFileSystem.unlink).toHaveBeenCalledWith('Saves/000001 - AUTOSAVE/pifo.ifo');
    expect(nfo).toHaveBeenCalledWith('Saves/000001 - AUTOSAVE', '', 1, false, undefined);
    expect(pifo).not.toHaveBeenCalled();
    expect(shot).toHaveBeenCalledTimes(1);
    expect(G.module.save).toHaveBeenCalledWith(true);
  });
});

describe('savenfo', () => {
  async function exportNfo(pcAutoSave: boolean | object){
    let written: GFFObject | undefined;
    jest.spyOn(GFFObject.prototype, 'export').mockImplementation(async function(this: GFFObject){ written = this; return undefined as any; });
    G.module.area = { areaName: { getValue: () => 'Ebon Hawk' } };
    G.module.timeManager = { year: 3951, month: 2, day: 9, hour: 13, minute: 4, second: 5, milisecond: 6, pauseDay: 1234, pauseTime: 5678 };
    G.TwoDAManager = { datatables: new Map([['loadscreens', { rows: { 0: { __rowlabel: '002ebo', bmpresref: 'LOAD_002EBO', musicresref: 'MUS_A_001' } } }]]) };
    await SaveGame.ExportSaveNFO('Saves/x', 'name', 1, pcAutoSave as any, '002ebo');
    const labels = written!.RootNode.fields.map((f: any) => f.label);
    const get = (l: string) => written!.RootNode.getFieldByLabel(l)?.getValue();
    return { labels, get, nfo: written! };
  }

  it('the PC autosave names its load screen and sets PCAUTOSAVE', async () => {
    const { labels, get } = await exportNfo(true);
    expect(get('PCAUTOSAVE')).toBe(1);
    expect(get('SCREENSHOT')).toBe('LOAD_002EBO');
    expect(labels).not.toContain('SAVEGAMENAME');
    expect(labels).not.toContain('LIVE1');
  });

  it('a normal save has no PCAUTOSAVE, SCREENSHOT or AUTOSAVEPARAMS', async () => {
    const { labels } = await exportNfo(false);
    expect(labels).not.toContain('PCAUTOSAVE');
    expect(labels).not.toContain('SCREENSHOT');
    expect(labels).not.toContain('AUTOSAVEPARAMS');
    expect(labels).toContain('SAVEGAMENAME');
  });

  it('the PC autosave records the transition in AUTOSAVEPARAMS', async () => {
    const { nfo } = await exportNfo({ waypoint: 'From_001ebo', movies: ['ObsidianEnt', '', '', '', '', ''] });
    const struct = nfo.RootNode.getFieldByLabel('AUTOSAVEPARAMS').getChildStructs()[0];
    const get = (l: string) => struct.getFieldByLabel(l).getValue();
    expect(get('LOADMUSIC')).toBe('MUS_A_001');
    expect(get('STARTWAYPOINT')).toBe('From_001ebo');
    expect(get('MOVIE1')).toBe('ObsidianEnt');
    expect(get('MOVIE6')).toBe('');
    expect([get('TIME_YEAR'), get('TIME_MONTH'), get('TIME_DAY'), get('TIME_HOUR')]).toEqual([3951, 2, 9, 13]);
    expect([get('TIME_MINUTE'), get('TIME_SECOND'), get('TIME_MILLISECOND')]).toEqual([4, 5, 6]);
    expect([get('TIME_PAUSEDAY'), get('TIME_PAUSETIME')]).toEqual([1234, 5678]);
    expect(struct.hasField('STATUSSUMMARY')).toBe(true);

    expect(SaveGame.readAutoSaveParams(nfo)).toEqual({
      waypoint: 'From_001ebo',
      movies: ['ObsidianEnt', '', '', '', '', ''],
      pauseDay: 1234,
      pauseTime: 5678,
    });
  });
});

describe('save list thumbnail', () => {
  it('a PC autosave shows its SCREENSHOT image without reading Screen.tga', async () => {
    const tga = jest.spyOn(TextureLoader.tgaLoader, 'fetchLocal');
    const load = jest.spyOn(TextureLoader, 'Load').mockResolvedValue({ name: 'load_002ebo' } as any);
    const save = Object.create(SaveGame.prototype) as SaveGame;
    Object.assign(save, { PCAUTOSAVE: true, SCREENSHOT: 'LOAD_002EBO', directory: 'Saves/000001 - AUTOSAVE', LASTMODULE: '002EBO' });
    await save.getThumbnail();
    expect(tga).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledWith('load_002ebo');
  });
});

describe('loading a PC autosave', () => {
  function nfoWith(params?: Record<string, any>){
    const nfo = new GFFObject();
    if(params){
      G.module.timeManager = { year: 0, month: 0, day: 0, hour: 0, minute: 0, second: 0, milisecond: 0, pauseDay: params.pauseDay, pauseTime: params.pauseTime };
      G.TwoDAManager = { datatables: new Map() };
      const { GFFField } = jest.requireActual('@core/resource/GFFField') as any;
      const { GFFDataType } = jest.requireActual('@core/enums/resource/GFFDataType') as any;
      nfo.RootNode.addField(new GFFField(GFFDataType.STRUCT, 'AUTOSAVEPARAMS')).addChildStruct(
        SaveGame.buildAutoSaveParams('002ebo', { waypoint: params.waypoint, movies: params.movies })
      );
    }
    return nfo;
  }

  it('enters the module like the transition: waypoint, movies and carried time, not a save load', async () => {
    const load = jest.spyOn(ModuleLoadCoordinator, 'LoadModule').mockResolvedValue(undefined as any);
    const save = Object.create(SaveGame.prototype) as SaveGame;
    const inventory = jest.fn(async () => undefined);
    Object.assign(save, { savenfo: nfoWith({ waypoint: 'From_001ebo', movies: ['m1', '', '', '', '', 'm6'], pauseDay: 7, pauseTime: 99 }), LASTMODULE: '002EBO', loadInventory: inventory });
    G.Module = { pendingTransitionTime: undefined };
    G.isLoadingSave = true;
    await save.enterPCAutoSaveModule();
    expect(inventory).toHaveBeenCalledTimes(1);
    expect(G.isLoadingSave).toBe(false);
    expect(G.Module.pendingTransitionTime).toEqual({ pauseDay: 7, pauseTime: 99 });
    expect(load).toHaveBeenCalledWith('002EBO', 'From_001ebo', 'm1', '', '', '', '', 'm6');
  });

  it('a PC autosave without params enters at the module entry', async () => {
    const load = jest.spyOn(ModuleLoadCoordinator, 'LoadModule').mockResolvedValue(undefined as any);
    const save = Object.create(SaveGame.prototype) as SaveGame;
    Object.assign(save, { savenfo: nfoWith(), LASTMODULE: '002EBO', loadInventory: jest.fn(async () => undefined) });
    G.Module = { pendingTransitionTime: undefined };
    await save.enterPCAutoSaveModule();
    expect(G.Module.pendingTransitionTime).toBeUndefined();
    expect(load).toHaveBeenCalledWith('002EBO', null, '', '', '', '', '', '');
  });

  it('a "*" start waypoint means none', () => {
    const nfo = nfoWith({ waypoint: '*', movies: [], pauseDay: 0, pauseTime: 0 });
    expect(SaveGame.readAutoSaveParams(nfo)?.waypoint).toBe('');
  });
});
