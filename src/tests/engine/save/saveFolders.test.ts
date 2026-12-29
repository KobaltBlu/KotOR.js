/**
 * Which folders in Saves are listed, and what a save without savenfo.res shows.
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
    readdir: async () => [...mockFiles.keys()].map((name) => name.split('/').join(require('path').sep)),
    isInReadOnlyInstall: async () => false,
    exists: async () => false,
  },
}));

import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { MenuSaveLoadMode } from '@core/enums/gui/MenuSaveLoadMode';
import { GFFField } from '@core/resource/GFFField';
import { GFFObject } from '@core/resource/GFFObject';
import { GUISaveGameItem } from '@engine/games/tsl/gui/GUISaveGameItem';
import { MenuSaveLoad } from '@engine/games/tsl/menu/MenuSaveLoad';
import { GameState } from '@engine/runtime/GameState';
import { SaveGame } from '@engine/save/SaveGame';
import { saveTimeToTicks } from '@engine/save/saveTime';

const G = GameState as any;
const strings: Record<number, string> = {
  48753: '<CUSTOM0> : <CUSTOM1>\n<CUSTOM2>',
  49126: '<CUSTOM0> <CUSTOM1>, <CUSTOM2> - <CUSTOM3>:<CUSTOM4>:<CUSTOM5>',
};

function addFolder(folder: string, day?: number){
  mockFiles.set(`Saves/${folder}/SAVEGAME.sav`, new Uint8Array(0));
  if(day === undefined) return;
  const nfo = new GFFObject();
  const stamp = new Uint8Array(8);
  new DataView(stamp.buffer).setBigUint64(0, saveTimeToTicks(new Date(Date.UTC(2023, 0, day))), true);
  nfo.RootNode.addField(new GFFField(GFFDataType.DWORD64, 'TIMESTAMP')).setData(stamp);
  nfo.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'SAVEGAMENAME')).setValue('Peragus');
  mockFiles.set(`Saves/${folder}/savenfo.res`, nfo.getExportBuffer());
}

function listed(): SaveGame[] {
  const menu: any = Object.create(MenuSaveLoad.prototype);
  Object.assign(menu, { mode: MenuSaveLoadMode.LOADGAME, filters: [], cFilterIndex: 0 });
  return menu.getSaveGames();
}

function rowText(node: SaveGame): string {
  const row = Object.create(GUISaveGameItem.prototype);
  row.node = node;
  return row.getNodeName();
}

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  G.GameKey = GameEngineType.TSL;
  G.module = undefined;
  G.TLKManager = { GetStringById: (id: number) => ({ Value: strings[id] ?? '' }) };
  mockFiles.clear();
  SaveGame.saves = [];
});

describe('save folders', () => {
  it('lists only the folders directly in Saves', async () => {
    addFolder('000099 - Game98', 2);
    addFolder('000099 - Game98/000097 - Game96', 3);
    addFolder('000002 - Game1', 1);
    await SaveGame.GetSaveGames(true);
    await SaveGame.loadAllNFO();
    expect(listed().map((save) => save.directory.replace(/\\/g, '/'))).toEqual(['Saves/000099 - Game98', 'Saves/000002 - Game1']);
  });

  it('TSL: lists a save without savenfo.res last, with no time, on the title screen', async () => {
    addFolder('000007 - Game6');
    addFolder('000002 - Game1', 1);
    await SaveGame.GetSaveGames(true);
    await SaveGame.loadAllNFO();
    const saves = listed();
    expect(saves.map((save) => save.folderName)).toEqual(['000002 - Game1', '000007 - Game6']);
    expect(rowText(saves[1])).toBe('0 : Old Save Game\n');
    expect(SaveGame.GetMostRecentSave()?.folderName).toBe('000002 - Game1');
  });

  it('TSL: lists it first, with the time now, during play', async () => {
    addFolder('000007 - Game6');
    addFolder('000002 - Game1', 1);
    await SaveGame.GetSaveGames(true);
    await SaveGame.loadAllNFO();
    G.module = {};
    const saves = listed();
    expect(saves.map((save) => save.folderName)).toEqual(['000007 - Game6', '000002 - Game1']);
    expect(rowText(saves[0])).toMatch(/^0 : Old Save Game\n\w{3} \d\d, \d{4} - \d\d:\d\d:\d\d$/);
  });

  it('KotOR: shows it with the number of its folder and no time played', async () => {
    G.GameKey = GameEngineType.KOTOR;
    strings[48519] = 'Game <CUSTOM0> - <CUSTOM1>h <CUSTOM2>m\n<CUSTOM3>';
    addFolder('000007 - Game6');
    await SaveGame.GetSaveGames(true);
    await SaveGame.loadAllNFO();
    expect(SaveGame.saves[0].getFullName()).toBe('Game 6 - 0h 0m\nOld Save Game');
  });
});
