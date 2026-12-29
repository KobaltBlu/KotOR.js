/**
 * Both games stop everything while they write a save, so its files all tell of
 * the same moment, and no second save or load can start in the middle.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { GameState } from '@engine/runtime/GameState';
import { AudioEngine } from '@engine/audio';
import { GameLoop } from '@engine/runtime/GameLoop';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { EngineMode } from '@engine/enums/engine';
import { SaveGame } from '@engine/save/SaveGame';
import { PerspectiveCamera } from '@gpu/scene/Camera';
import { CurrentGame } from '@engine/save/CurrentGame';
import { SaveSpace } from '@engine/save/SaveSpace';
import { SaveLoadAudit } from '@engine/save/SaveLoadAudit';
import { GameplayCapture } from '@engine/render/GameplayCapture';
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';
import { InventoryManager, PartyManager } from '@engine/managers';

const settle = async () => { for(let i = 0; i < 40; i++) await Promise.resolve(); };

let G: any, order: string[], store: () => void, screen: any;
beforeEach(() => {
  G = GameState as any;
  order = [];
  store = () => {};
  screen = { open: jest.fn(), close: jest.fn(), setProgress: () => {}, showSavingMessage: async () => {} };
  G.GameKey = GameEngineType.TSL;
  G.Mode = EngineMode.INGAME;
  G.isLoadingSave = false;
  G.loadingModule = false;
  G.CutsceneManager = { active: true };
  G.MenuManager = { LoadScreen: screen };
  G.PartyManager = { party: [], Export: async () => { order.push('party'); } };
  G.module = { filename: '001ebo', save: () => new Promise<void>((resolve) => { order.push('module'); store = resolve; }) };
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(SaveSpace, 'hasRoomFor').mockResolvedValue(true);
  jest.spyOn(SaveGame, 'ensureSlotFolder').mockImplementation(async (name) => 'Saves/' + name);
  jest.spyOn(GameFileSystem, 'readdir').mockResolvedValue(['Saves/old/savenfo.res']);
  jest.spyOn(GameFileSystem, 'unlink').mockImplementation(async () => { order.push('old files'); });
  jest.spyOn(CurrentGame, 'ExportToSaveFolder').mockImplementation(async (folder) => { order.push(folder); });
  jest.spyOn(SaveGame, 'ExportGlobalVars').mockResolvedValue(undefined);
  jest.spyOn(SaveGame, 'ExportSaveNFO').mockResolvedValue(undefined);
  jest.spyOn(SaveGame.prototype, 'loadNFO').mockResolvedValue(undefined as any);
  jest.spyOn(SaveLoadAudit, 'logExportSnapshot').mockImplementation(() => {});
  jest.spyOn(GameplayCapture, 'GetScreenShot').mockResolvedValue({ export: async (): Promise<void> => {} } as any);
});
afterEach(async () => { store(); await settle(); jest.restoreAllMocks(); });

describe('writing a save', () => {
  it('holds the world still until every file is written', async () => {
    const played = jest.spyOn(GameLoop, 'UpdateIngame').mockImplementation(() => {});
    jest.spyOn(GameLoop, 'updateRealTime').mockImplementation(() => {});
    jest.spyOn(AudioEngine, 'GetAudioEngine').mockReturnValue({ update: () => {} } as any);
    jest.spyOn(GameLoop, 'present').mockImplementation(() => {});
    jest.spyOn(GameLoop, 'scheduleNextUpdate').mockImplementation(() => {});
    Object.assign(G, {
      stats: { begin: () => {}, end: () => {} }, clock: { update: () => {}, getDelta: () => 0.02 },
      controls: { Update: () => {}, isCursorHidden: () => false }, scene_cursor_holder: {}, camera: new PerspectiveCamera(), currentCamera: new PerspectiveCamera(), loadingTextures: true,
      VideoManager: { isMoviePlaying: () => false }, FadeOverlayManager: { isFading: () => false, isObscuring: () => false },
    });
    G.MenuManager.Update = () => {};
    GameLoop.Update();
    expect(played).toHaveBeenCalledTimes(1);

    const save = SaveGame.QuickSave();
    await settle();
    GameLoop.Update();
    GameLoop.Update();
    expect(played).toHaveBeenCalledTimes(1);

    store();
    await save;
    GameLoop.Update();
    expect(played).toHaveBeenCalledTimes(2);
  });

  it('a second save waits its turn, so two never write at once', async () => {
    const first = SaveGame.WriteAutoSave();
    await settle();
    const second = SaveGame.SaveCurrentGame('later', 7);
    await settle();
    expect(order).toEqual(['module']);
    store();
    await first;
    await settle();
    expect(order).toEqual(['module', 'old files', 'Saves/000001 - AUTOSAVE', 'party', 'module']);
    store();
    await second;
    expect(order.slice(5)).toEqual(['old files', 'Saves/000007 - Game6', 'party']);
  });

  it('a quick save asked for during another save is dropped', async () => {
    const first = SaveGame.QuickSave();
    await settle();
    await SaveGame.QuickSave();
    store();
    await first;
    await settle();
    expect(order.filter(step => step === 'module')).toHaveLength(1);
  });

  it('a module change waits for the save to finish', async () => {
    const left = jest.fn();
    G.module.area = { runOnExitScript: left };
    G.MenuManager.LoadScreen.setLoadBackground = async () => { throw new Error('far enough'); };
    const save = SaveGame.QuickSave();
    await settle();
    const change = ModuleLoadCoordinator.LoadModule('002ebo').catch((): void => {});
    await settle();
    expect(left).not.toHaveBeenCalled();
    store();
    await save;
    await change;
    expect(left).toHaveBeenCalledTimes(1);
    expect(order).toContain('party');
  });

  it('a save that fails leaves the old one, takes the load screen away and lets the game go on', async () => {
    G.module.save = async () => { throw new Error('cannot be stored'); };
    await expect(SaveGame.QuickSave()).rejects.toThrow('cannot be stored');
    expect(order).toEqual([]);
    expect(screen.close).toHaveBeenCalledTimes(1);

    G.module.save = async () => { order.push('module'); };
    await SaveGame.QuickSave();
    expect(order).toEqual(['module', 'old files', 'Saves/000000 - QUICKSAVE', 'party']);
  });
});

describe('storing the inventory and the companions', () => {
  it('reports what went wrong instead of never finishing', async () => {
    const late = new Promise((resolve) => setTimeout(resolve, 50, 'never finished'));
    G.InventoryManager = InventoryManager;
    InventoryManager.inventory = [{ save: () => { throw new Error('bad item'); } }] as any;
    await expect(Promise.race([InventoryManager.Save(), late])).rejects.toThrow('bad item');
    InventoryManager.inventory = [];

    jest.spyOn(PartyManager, 'ExportPlayerCharacter').mockRejectedValue(new Error('bad player'));
    PartyManager.NPCS = {} as any;
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(Promise.race([PartyManager.ExportPartyMemberTemplates(), late])).rejects.toThrow('bad player');
  });
});
