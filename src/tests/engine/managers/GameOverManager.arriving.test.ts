import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { EngineMode } from '@engine/enums/engine';
import { GameOverManager } from '@engine/managers/GameOverManager';
import { setMultiplayerRole } from '@engine/multiplayer/multiplayerRole';
import { GameState } from '@engine/runtime/GameState';

let lost: ReturnType<typeof jest.spyOn>;

beforeEach(() => {
  Object.assign(GameState as any, {
    module: { area: {}, readyToProcessEvents: true }, Mode: EngineMode.INGAME, MenuManager: { activeModals: [] },
    PartyManager: { party: [{ isDead: () => true }] },
  });
  GameOverManager.gameOver = GameOverManager.endGamePending = GameOverManager.suspendTempDeath = false;
  lost = jest.spyOn(GameOverManager, 'RunDeathSequence').mockImplementation(() => {});
});

afterEach(() => {
  setMultiplayerRole('single');
  jest.restoreAllMocks();
});

describe('a fallen host in a new area', () => {
  it('is not the end while the others are still on their way', () => {
    let notice = 'Waiting for Anna';
    setMultiplayerRole('host', { holdsStart: () => notice });
    GameOverManager.TempDeathUpdate(1);
    expect(lost).not.toHaveBeenCalled();
    notice = '';
    GameOverManager.TempDeathUpdate(1);
    expect(lost).toHaveBeenCalledTimes(1);
  });

  it('is not the end before the area is ready', () => {
    setMultiplayerRole('host');
    (GameState as any).module.readyToProcessEvents = false;
    GameOverManager.TempDeathUpdate(1);
    expect(lost).not.toHaveBeenCalled();
  });

  it('is the end in a game with one player', () => {
    GameOverManager.TempDeathUpdate(1);
    expect(lost).toHaveBeenCalledTimes(1);
  });
});

describe('the end of the story', () => {
  it('reaches the guests before the host is back in the main menu', () => {
    const said: string[] = [];
    jest.spyOn(GameOverManager, 'QuitToMainMenu').mockImplementation(() => { said.push('menu'); });
    setMultiplayerRole('host', { storyEnded: () => said.push('ended') });
    GameOverManager.EndGame();
    GameOverManager.UpdateDeathSequence();
    expect(said).toEqual(['ended', 'menu']);
  });
});
