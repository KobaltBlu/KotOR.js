import * as path from 'path';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GFFDataType } from '@core/enums/resource/GFFDataType';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { GFFObject } from '@core/resource/GFFObject';
import type { SaveFiles } from '@engine/multiplayer/guest-saves/guestSave';
import { newMultiplayerFile, setField, setText } from '@engine/multiplayer/guest-saves/multiplayerFile';
import { packSave, unpackSave } from '@engine/multiplayer/guest-saves/packSave';
import { storeSave } from '@engine/multiplayer/guest-saves/storeSave';
import { SaveGame } from '@engine/save/SaveGame';

jest.mock('@engine/save/SaveGame', () => ({ SaveGame: class {
  static saves: any[] = [];
  static NEXT_SAVE_ID = 0;
  static base_directory = 'Saves';
  static ensureSlotFolder(name: string){ return Promise.resolve(`Saves/${name}`); }
  static cleanSaveFolder(){ return Promise.resolve(); }
  static listSave(folderName: string, slot: number){
    const at = this.saves.findIndex((s) => s.getSaveNumber() === slot);
    this.saves.splice(at < 0 ? this.saves.length : at, 1, { folderName, directory: `Saves/${folderName}`, readOnly: false, getSaveNumber: () => slot });
    this.NEXT_SAVE_ID = Math.max(this.NEXT_SAVE_ID, slot + 1);
    return Promise.resolve();
  }
} }));

const disk = new Map<string, Uint8Array>();
const key = (file: any) => path.normalize(file);

beforeEach(async () => {
  disk.clear();
  (SaveGame as any).saves = [];
  (SaveGame as any).NEXT_SAVE_ID = 0;
  jest.spyOn(GameFileSystem, 'exists').mockImplementation(async (file: any) => [...disk.keys()].some((name) => name.startsWith(key(file))));
  jest.spyOn(GameFileSystem, 'readFile').mockImplementation(async (file: any) => disk.get(key(file)) as any);
  jest.spyOn(GameFileSystem, 'writeFile').mockImplementation(async (file: any, data: any) => { disk.set(key(file), data); return true as any; });
});

function saveFrom(origin: string, time = 40): SaveFiles {
  const info = new GFFObject();
  setField(info.RootNode, GFFDataType.DWORD, 'TIMEPLAYED', time);
  const data = info.getExportBuffer();
  const extra = newMultiplayerFile(data);
  setText(extra.RootNode, 'Origin', origin);
  return new Map([['savenfo.res', data], ['SAVEGAME.sav', new Uint8Array([time])], ['MULTIPLAYER.res', extra.getExportBuffer()]]);
}
const folders = () => SaveGame.saves.map((s) => s.folderName);

describe('a guest\'s copy of a save', () => {
  it('never takes the slots of their own quick and automatic saves', async () => {
    await storeSave(saveFrom('game 0'));
    await storeSave(saveFrom('game 1'));
    expect(folders()).toEqual(['000002 - Game1', '000003 - Game2']);
  });

  it('replaces the copy made from the same slot before', async () => {
    await storeSave(saveFrom('game 0', 40));
    await storeSave(saveFrom('game 5', 50));
    await storeSave(saveFrom('game 0', 60));
    expect(folders()).toEqual(['000002 - Game1', '000003 - Game2']);
    expect(disk.get(path.normalize('Saves/000002 - Game1/SAVEGAME.sav'))).toEqual(new Uint8Array([60]));
  });

  it('leaves a slot alone once the player saved a game of their own there', async () => {
    await storeSave(saveFrom('game 0', 40));
    const info = new GFFObject();
    setField(info.RootNode, GFFDataType.DWORD, 'TIMEPLAYED', 9999);
    disk.set(path.normalize('Saves/000002 - Game1/savenfo.res'), info.getExportBuffer());
    await storeSave(saveFrom('game 0', 60));
    expect(folders()).toEqual(['000002 - Game1', '000003 - Game2']);
  });

  it('passes over a folder another window made', async () => {
    disk.set(path.normalize('Saves/000002 - Game1/SAVEGAME.sav'), new Uint8Array([1]));
    await storeSave(saveFrom('game 0'));
    expect(folders()).toEqual(['000003 - Game2']);
  });

  it('is refused when it holds anything else', async () => {
    await expect(storeSave(new Map([...saveFrom('game 0'), ['dialog.tlk', new Uint8Array(1)]]))).rejects.toThrow('not a save');
    await expect(storeSave(new Map([['SAVEGAME.sav', new Uint8Array(1)]]))).rejects.toThrow('not a save');
    expect(disk.size).toBe(0);
  });

  it('comes out of its package as it went in', async () => {
    const files = saveFrom('game 0');
    const back = await unpackSave(await packSave(files));
    expect([...back].map(([name, data]) => [name, [...data]])).toEqual([...files].map(([name, data]) => [name, [...data]]));
  });
});
