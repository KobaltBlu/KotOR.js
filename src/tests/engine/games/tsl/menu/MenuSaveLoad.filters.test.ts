/**
 * TSL's save list and "last save" on the death screen go by the character's
 * name in savenfo.res, read here with the real loader from real GFF files.
 * @jest-environment node
 */
import '@engine/module';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockFiles = new Map<string, Uint8Array>();
jest.mock('@core/filesystem/GameFileSystem', () => ({
  ...(jest.requireActual('@core/filesystem/GameFileSystem') as object),
  GameFileSystem: {
    readFile: async (name: string) => {
      const file = mockFiles.get(name.replace(/\\/g, '/'));
      if(!file) throw Object.assign(new Error(name), { name: 'NotFoundError' });
      return file;
    },
    exists: async () => false,
  },
}));

import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { MenuSaveLoadMode } from '@core/enums/gui/MenuSaveLoadMode';
import { MenuSaveLoad } from '@engine/games/tsl/menu/MenuSaveLoad';
import { GameOverManager } from '@engine/managers/GameOverManager';
import { PartyManager } from '@engine/managers/PartyManager';
import { Module } from '@engine/module/Module';
import { SaveGame } from '@engine/save/SaveGame';

const FILETIME_UNIX_EPOCH_MS = 11644473600000;

function addSave(folder: string, pcName: string | undefined, day: number){
  const nfo = new GFFObject();
  const stamp = new Uint8Array(8);
  new DataView(stamp.buffer).setBigUint64(0, BigInt(Date.UTC(2023, 0, day) + FILETIME_UNIX_EPOCH_MS) * 10000n, true);
  nfo.RootNode.addField(new GFFField(GFFDataType.DWORD64, 'TIMESTAMP')).setData(stamp);
  if(pcName !== undefined) nfo.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'PCNAME')).setValue(pcName);
  mockFiles.set(`Saves/${folder}/savenfo.res`, nfo.getExportBuffer());
  SaveGame.AddSaveGame(new SaveGame(folder, { loadNFO: false }));
}

function playAs(first: string, last = ''){
  const template = new GFFObject();
  template.RootNode.addField(new GFFField(GFFDataType.CEXOLOCSTRING, 'FirstName')).setValue(first);
  template.RootNode.addField(new GFFField(GFFDataType.CEXOLOCSTRING, 'LastName')).setValue(last);
  PartyManager.ActualPlayerTemplate = template;
}

const label = () => ({ text: '', setText(text: string){ this.text = text; }, setTextColor(){}, setFillTexture(){}, show(){}, hide(){} });
function menuFor(mode: MenuSaveLoadMode): any {
  const menu: any = Object.create(MenuSaveLoad.prototype);
  Object.assign(menu, { mode, filters: [], cFilterIndex: 0 });
  return menu;
}
const listed = (menu: any) => menu.getSaveGames().map((save: SaveGame) => save.isNewSave ? 'NEW' : save.folderName);

const G = GameState as any;
beforeEach(async () => {
  G.GameKey = GameEngineType.TSL;
  G.PartyManager = PartyManager;
  G.module = undefined;
  G.SaveGame = undefined;
  PartyManager.Player = undefined;
  mockFiles.clear();
  SaveGame.saves = [];
  addSave('000000 - QUICKSAVE', 'Jarus Mikial', 9);
  addSave('000001 - AUTOSAVE', 'Dacen Pher', 5);
  addSave('000002 - Game1', 'Dacen Pher', 4);
  addSave('000003 - Game2', 'Jarus Mikial', 3);
  addSave('000004 - Game3', undefined, 2);
  addSave('000005 - Game4', 'Dacen Pher', 8);
  addSave('000006 - Game5', 'Atton', 10);
  await SaveGame.loadAllNFO();
});

describe('TSL save list', () => {
  it('starts on the current character and lists only their saves, newest first', () => {
    G.module = Object.create(Module.prototype);
    playAs('Dacen Pher');
    const menu = menuFor(MenuSaveLoadMode.LOADGAME);
    menu.startFilters();
    expect(menu.filters).toEqual(['Atton', 'Jarus Mikial', 'Dacen Pher']);
    expect(listed(menu)).toEqual(['000005 - Game4', '000001 - AUTOSAVE', '000002 - Game1', '000004 - Game3']);
  });

  it('keeps every save within reach of the filter button', () => {
    G.module = Object.create(Module.prototype);
    playAs('Dacen Pher');
    const menu = menuFor(MenuSaveLoadMode.LOADGAME);
    menu.startFilters();
    const seen = new Set<string>();
    menu.filters.forEach((_: string, index: number) => {
      menu.cFilterIndex = index;
      listed(menu).forEach((folder: string) => seen.add(folder));
    });
    expect(seen.size).toBe(SaveGame.saves.length);
  });

  it('starts on whoever saved last from the main menu', () => {
    playAs('Dacen Pher');
    const menu = menuFor(MenuSaveLoadMode.LOADGAME);
    menu.startFilters();
    expect(menu.filters[menu.cFilterIndex]).toBe('Atton');
  });

  it('adds a character with no save yet, with only the new slot to save in', () => {
    SaveGame.saves = SaveGame.saves.filter((save) => save.PCNAME);
    G.module = Object.create(Module.prototype);
    playAs('Mira', 'Vey');
    const menu = menuFor(MenuSaveLoadMode.SAVEGAME);
    menu.startFilters();
    expect(menu.filters[menu.cFilterIndex]).toBe('Mira Vey');
    expect(listed(menu)).toEqual(['NEW']);
  });

  it('says so when the chosen character has nothing to load', () => {
    G.TLKManager = { GetStringById: (id: number) => ({ Value: `tlk ${id}` }) };
    const menu = menuFor(MenuSaveLoadMode.LOADGAME);
    for(const name of ['LBL_PCNAME', 'LBL_TIMEPLAYED', 'LBL_SCREENSHOT', 'LBL_PM1', 'LBL_PM2', 'LBL_PM3', 'LBL_PLANETNAME', 'LBL_AREANAME', 'BTN_SAVELOAD', 'BTN_DELETE', 'BTN_FILTER']) menu[name] = label();
    menu.filters = ['Mira Vey'];
    menu.UpdateSelected();
    expect(menu.LBL_SCREENSHOT.text).toBe('tlk 128527');
    expect(menu.BTN_FILTER.text).toBe('Mira Vey');
  });
});

describe('TSL last save on the death screen', () => {
  let load: any, message: any;
  beforeEach(() => {
    load = jest.spyOn(SaveGame.prototype, 'load').mockImplementation(async function(this: SaveGame){} as any);
    load.mockClear();
    message = jest.fn();
    G.MenuManager = { ClearMenus: jest.fn(), InGameConfirm: { fromStringRef: message } };
    G.FadeOverlayManager = { Stop: jest.fn() };
    GameOverManager.gameOver = true;
  });

  it('loads the current character\'s newest save, whatever the case of the name', async () => {
    playAs('DACEN PHER');
    expect(await GameOverManager.LoadMostRecentSave()).toBe(true);
    expect(load.mock.contexts.map((save: SaveGame) => save.folderName)).toEqual(['000005 - Game4']);
  });

  it('counts the save this game came from, though it carries a companion\'s name', async () => {
    playAs('Dacen Pher');
    G.SaveGame = SaveGame.saves.find((save) => save.PCNAME === 'Atton');
    await GameOverManager.LoadMostRecentSave();
    expect(load.mock.contexts.map((save: SaveGame) => save.folderName)).toEqual(['000006 - Game5']);
  });

  it('loads nobody else\'s game', async () => {
    playAs('Mira Vey');
    expect(await GameOverManager.LoadMostRecentSave()).toBe(false);
    expect(load).not.toHaveBeenCalled();
    expect(message).toHaveBeenCalledWith(42491);
  });

  it('reads the save files first when they have not been read yet', async () => {
    SaveGame.saves = SaveGame.saves.map((save) => new SaveGame(save.folderName, { loadNFO: false }));
    playAs('Jarus Mikial');
    await GameOverManager.LoadMostRecentSave();
    expect(load.mock.contexts.map((save: SaveGame) => save.folderName)).toEqual(['000000 - QUICKSAVE']);
  });
});
