/**
 * What the second game's title screen keeps between visits.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GameEngineType } from '@core/enums/engine/GameEngineType';
import { noteQueuedMovie, rememberTitleScreen, titlePlayer, titleScene, titleSceneModel } from '@engine/games/tsl/titleScreen';
import { GameState } from '@engine/runtime/GameState';

const gs = GameState as any;
let options: Record<string, any>;
let globals: Record<string, number>;

beforeEach(() => {
  options = {};
  globals = { GBL_MAIN_SITH_LORD: 3 };
  gs.GameKey = GameEngineType.TSL;
  gs.module = {};
  gs.iniConfig = {
    getProperty: (key: string) => options[key], setProperty: (key: string, value: any) => { options[key] = value; }, save: jest.fn(),
  };
  gs.GlobalVariableManager = {
    GetGlobalNumber: (name: string) => globals[name], SetGlobalNumber: (name: string, value: number) => { globals[name] = value; },
  };
  gs.PartyManager = {
    Player: { gender: 1, appearance: 134, equipment: { ARMOR: { getBodyVariationByte: () => 9, getTextureVariation: () => 4 } } },
  };
});

describe('title screen', () => {
  it('shows a scene per villain, and the first one when nothing fits', () => {
    expect([0, 1, 2, 3, 4, 9].map(titleSceneModel))
      .toEqual(['mainmenu01', 'mainmenu02', 'mainmenu03', 'mainmenu04', 'mainmenu05', 'mainmenu01']);
  });

  it('remembers the story and how the player looks', () => {
    rememberTitleScreen();
    expect(titleScene()).toBe(3);
    expect(titlePlayer()).toEqual({ gender: 1, appearance: 134, bodyVariation: 9, textureVariation: 4 });
    expect(gs.iniConfig.save).toHaveBeenCalled();
  });

  it('leaves the options alone in the first game and outside a game', () => {
    gs.GameKey = GameEngineType.KOTOR;
    rememberTitleScreen();
    gs.GameKey = GameEngineType.TSL;
    gs.module = undefined;
    rememberTitleScreen();
    expect(options).toEqual({});
  });

  it('counts a finished game when an ending is queued', () => {
    noteQueuedMovie('permov01');
    expect(globals.GBL_GAME_COMPLETE).toBeUndefined();
    noteQueuedMovie('MALMOV12');
    noteQueuedMovie('malmov14');
    expect(options['Game Options.GameCompleted']).toBe(2);
    expect(globals.GBL_GAME_COMPLETE).toBe(2);
  });
});
