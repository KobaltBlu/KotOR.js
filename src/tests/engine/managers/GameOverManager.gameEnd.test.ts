/**
 * A host such as the combat simulator can take the end of the game over.
 * Without one the game ends as it always does.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/save/SaveGame', () => ({ SaveGame: {} }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: { beginDeathCamera: () => {}, endDeathCamera: () => {} } }));
jest.mock('@engine/runtime/ModuleLoadCoordinator', () => ({ ModuleLoadCoordinator: { UnloadModule: jest.fn() } }));
jest.mock('@engine/managers/FactionManager', () => ({ FactionManager: {} }));
jest.mock('@engine/runtime/EngineModeController', () => ({ EngineModeController: { SetEngineMode: jest.fn() } }));

import { GameOverManager } from '@engine/managers/GameOverManager';
import { GameState } from '@engine/runtime/GameState';
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { EngineMode } from '@engine/enums/engine/EngineMode';

describe('the end of the game', () => {
  beforeEach(() => {
    GameOverManager.Reset();
    Object.assign(GameState as any, {
      GameKey: GameEngineType.KOTOR, Mode: EngineMode.INGAME, module: { area: {} },
      MenuManager: { activeModals: [], ClearMenus: () => {} },
      PartyManager: { party: [{ isDead: () => true }] },
      FadeOverlayManager: { FadeOut: () => {} },
      CutsceneManager: { active: false, endConversation: jest.fn() },
    });
  });
  afterEach(() => { GameOverManager.onGameEnd = null; });

  it('comes when the party has fallen and no host is there', () => {
    GameOverManager.TempDeathUpdate(0.01);
    expect(GameOverManager.GetGameOver()).toBe(true);
  });

  it('is left to the host when there is one', () => {
    const ended = jest.fn();
    GameOverManager.onGameEnd = ended;
    GameOverManager.TempDeathUpdate(0.01);
    GameOverManager.EndGame(true);
    GameOverManager.QuitToMainMenu();
    expect(ended).toHaveBeenCalledTimes(3);
    expect(GameOverManager.GetGameOver()).toBe(false);
    expect(ModuleLoadCoordinator.UnloadModule).not.toHaveBeenCalled();
  });
});
