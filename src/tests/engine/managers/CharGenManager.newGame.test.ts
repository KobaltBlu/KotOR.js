import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { CharGenManager } from '@engine/managers/CharGenManager';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';
import { CurrentGame } from '@engine/save/CurrentGame';

const template = {};
const creature: any = { equipment: { ARMOR: 'clothes' }, save: () => template, getPortraitResRef: () => 'po_pfha1' };
const mainMenu = { close: () => { activeMenus.length = 0; } };
const activeMenus: unknown[] = [];
let loadModule: ReturnType<typeof jest.spyOn>;

beforeEach(() => {
  const G = GameState as any;
  activeMenus.splice(0, activeMenus.length, mainMenu);
  G.module = undefined;
  G.GlobalVariableManager = { Init: () => {} };
  G.PartyManager = { ResetForNewGame: jest.fn(), AddPortraitToOrder: () => {}, GetPlayedSeconds: () => 0, SetPlayedSeconds: () => {} };
  G.MenuManager = {
    MainMenu: mainMenu, activeMenus, LoadCharGenGameMenus: async () => {},
    LoadScreen: { setLoadBackground: async () => {}, open: () => {}, close: () => {}, setHintMessage: () => {} },
    CharGenClass: { Init: async () => {}, open: () => {} },
  };
  CharGenManager.selectedCreature = creature;
  jest.spyOn(CharGenManager, 'Init').mockResolvedValue(undefined as never);
  jest.spyOn(CharGenManager, 'LoadBackgroundMusic').mockResolvedValue(undefined as never);
  jest.spyOn(CurrentGame, 'InitGameInProgressFolder').mockResolvedValue(undefined as never);
  loadModule = jest.spyOn(ModuleLoadCoordinator, 'LoadModule').mockImplementation((() => {}) as never);
});

afterEach(() => {
  setMultiplayerRole('single');
  jest.restoreAllMocks();
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('Play on the last step of character creation', () => {
  it('starts the game at once for someone who plays alone', async () => {
    CharGenManager.finalizeAndStartGame();
    await settle();
    expect(loadModule).toHaveBeenCalledTimes(1);
    expect(GameState.PartyManager.PlayerTemplate).toBe(template);
  });

  it('waits in multiplayer until it is told to begin', async () => {
    let begin = () => {};
    setMultiplayerRole('host', { heroMade: (start) => { begin = start; return true; } });
    CharGenManager.finalizeAndStartGame();
    await settle();
    expect(loadModule).not.toHaveBeenCalled();
    expect(GameState.PartyManager.ResetForNewGame).not.toHaveBeenCalled();
    begin();
    await settle();
    expect(loadModule).toHaveBeenCalledTimes(1);
  });

  it('starts at once for a host nobody holds up', async () => {
    setMultiplayerRole('host', { heroMade: () => false });
    CharGenManager.finalizeAndStartGame();
    await settle();
    expect(loadModule).toHaveBeenCalledTimes(1);
  });
});

describe('character creation is open', () => {
  it('from New Game until the game begins', async () => {
    expect(CharGenManager.isOpen()).toBe(false);
    await CharGenManager.Start();
    expect(CharGenManager.isOpen()).toBe(true);
    CharGenManager.finalizeAndStartGame();
    expect(CharGenManager.isOpen()).toBe(false);
  });

  it('until the player goes back to the main menu', async () => {
    await CharGenManager.Start();
    activeMenus.push(mainMenu);
    expect(CharGenManager.isOpen()).toBe(false);
  });
});
