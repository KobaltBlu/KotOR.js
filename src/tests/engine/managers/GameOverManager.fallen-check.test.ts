/**
 * When the check on fallen party members runs: on real time, in play, menus
 * and conversations alike. A TSL message box holds it, K1's does not.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

jest.mock('@engine/runtime/GameState', () => ({ GameState: {} }));
jest.mock('@engine/nwscript/NWScript', () => ({ NWScript: {} }));
jest.mock('@engine/save/SaveGame', () => ({ SaveGame: {} }));
jest.mock('@engine/render/FollowerCamera', () => ({ FollowerCamera: { beginDeathCamera: () => {}, endDeathCamera: () => {} } }));
jest.mock('@engine/runtime/ModuleLoadCoordinator', () => ({ ModuleLoadCoordinator: {} }));
jest.mock('@engine/managers/FactionManager', () => ({ FactionManager: {} }));
jest.mock('@engine/runtime/EngineModeController', () => ({ EngineModeController: {
  SetEngineMode: (mode: number) => { require('@engine/runtime/GameState').GameState.Mode = mode; },
} }));

import { GameOverManager } from '@engine/managers/GameOverManager';
import { GameState } from '@engine/runtime/GameState';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { EngineMode } from '@engine/enums/engine/EngineMode';

const G = GameState as any;
let revive: any;

function setup(game: GameEngineType, mode: EngineMode, dead: boolean[], modals = 0){
  Object.assign(G, {
    GameKey: game, Mode: mode, module: { area: {} },
    MenuManager: { activeModals: new Array(modals).fill({}), ClearMenus: () => {} },
    PartyManager: { party: dead.map((down) => ({ isDead: () => down })) },
    FadeOverlayManager: { FadeOut: () => {} },
    CutsceneManager: { active: mode === EngineMode.DIALOG, endConversation: jest.fn() },
  });
}

beforeEach(() => {
  GameOverManager.Reset();
  revive = jest.spyOn(GameOverManager, 'resurrectDeadPartyMembers').mockImplementation(() => {});
  revive.mockClear();
});

describe('the check on fallen party members', () => {
  it.each([EngineMode.INGAME, EngineMode.GUI, EngineMode.DIALOG, EngineMode.FREELOOK])('counts in mode %s', (mode) => {
    setup(GameEngineType.KOTOR, mode, [false, true]);
    GameOverManager.TempDeathUpdate(4);
    expect(revive).not.toHaveBeenCalled();
    GameOverManager.TempDeathUpdate(1.5);
    expect(revive).toHaveBeenCalledTimes(1);
  });

  it('goes on behind a K1 message box; TSL waits and then counts the time it was up', () => {
    setup(GameEngineType.KOTOR, EngineMode.INGAME, [false, true], 1);
    GameOverManager.TempDeathUpdate(6);
    expect(revive).toHaveBeenCalledTimes(1);

    GameOverManager.Reset();
    setup(GameEngineType.TSL, EngineMode.INGAME, [false, true], 1);
    GameOverManager.TempDeathUpdate(6);
    expect(revive).toHaveBeenCalledTimes(1);
    G.MenuManager.activeModals = [];
    GameOverManager.TempDeathUpdate(0.01);
    expect(revive).toHaveBeenCalledTimes(2);
  });

  it('ends the game mid-conversation, closing the conversation first', () => {
    setup(GameEngineType.KOTOR, EngineMode.DIALOG, [true, true]);
    GameOverManager.TempDeathUpdate(0.01);
    expect(G.CutsceneManager.endConversation).toHaveBeenCalledWith(true, false);
    expect(GameOverManager.GetGameOver()).toBe(true);
    expect(G.Mode).toBe(EngineMode.INGAME);
  });
});
