/**
 * @jest-environment node
 *
 * Starting character creation must not hand the music back to the main menu.
 * The main menu used to stay under the load screen, so closing the load screen
 * reshowed it and restarted the main menu track over the chargen track.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const log: string[] = [];
const stack: string[] = [];

function makeMenu(name: string, onShow?: () => void){
  return {
    open: jest.fn(() => {
      stack.push(name);
      log.push('open ' + name);
    }),
    close: jest.fn(() => {
      const i = stack.indexOf(name);
      if(i >= 0) stack.splice(i, 1);
      log.push('close ' + name);
      // The menu stack reshows the new top menu when one is removed.
      const top = stack[stack.length - 1];
      if(top) menus[top].show();
    }),
    show: jest.fn(() => onShow?.()),
    Init: jest.fn(async () => {}),
    setLoadBackground: jest.fn(async () => {}),
    setHintMessage: jest.fn(),
  };
}

const audioEngine = {
  setAudioBuffer: jest.fn((_type: string, _data: ArrayBuffer, name: string) => {
    log.push('music ' + name);
  }),
  areaMusicDayAudioEmitter: { play: jest.fn() },
};

const menus: any = {
  MainMenu: makeMenu('MainMenu', () => audioEngine.setAudioBuffer('BACKGROUND_MUSIC_DAY', new ArrayBuffer(0), 'mus_theme_cult')),
  LoadScreen: makeMenu('LoadScreen'),
  CharGenClass: makeMenu('CharGenClass'),
  LoadCharGenGameMenus: jest.fn(async () => {}),
};

const mockGameState: any = { GameKey: 'KOTOR', MenuManager: menus };

jest.mock("@engine/runtime/GameState", () => ({ GameState: mockGameState }));
jest.mock("@core/enums/engine", () => ({ GameEngineType: { KOTOR: 'KOTOR', TSL: 'TSL' } }));
jest.mock("@engine/audio/AudioEngine", () => ({ AudioEngine: { GetAudioEngine: () => audioEngine } }));
jest.mock("@engine/audio/AudioLoader", () => ({
  AudioLoader: { LoadMusic: jest.fn(async () => new Uint8Array(4)) },
}));
jest.mock("@core/managers/TwoDAManager", () => ({ TwoDAManager: {} }));
jest.mock("@engine/render/gpu/GpuOdysseyModel", () => ({ GpuOdysseyModel: {} }));
jest.mock("@engine/rules/skillPoints", () => ({}));
jest.mock("@engine/games/CharGenClasses", () => ({ charGenClasses: {} }));
jest.mock("@engine/gui", () => ({ LBL_3DView: class {} }));
jest.mock("@engine/odyssey", () => ({ OdysseyModel: class {} }));
jest.mock("@core/resource/GFFField", () => ({ GFFField: class {} }));
jest.mock("@core/resource/GFFObject", () => ({ GFFObject: class {} }));
jest.mock("@core/resource/GFFStruct", () => ({ GFFStruct: class {} }));
jest.mock("@core/resource/LTRObject", () => ({ LTRObject: class {} }));
jest.mock("@engine/loaders", () => ({ MDLLoader: {}, ResourceLoader: {} }));
jest.mock("@engine/save/CurrentGame", () => ({ CurrentGame: {} }));
jest.mock("@engine/talents", () => ({ TalentFeat: class {} }));
jest.mock("@core/resource/CExoLocString", () => ({ CExoLocString: class {} }));
jest.mock("@engine/rules/levelUp", () => ({}));
jest.mock("@engine/rules/chargenAppearance", () => ({}));
jest.mock("@engine/module/creature/Creature", () => ({ createDefaultPartyFollowInfo: jest.fn() }));
jest.mock("@engine/runtime/ModuleLoadCoordinator", () => ({ ModuleLoadCoordinator: {} }));

import { CharGenManager } from "@engine/managers/CharGenManager";

describe("CharGenManager.Start music", () => {
  beforeEach(() => {
    log.length = 0;
    stack.length = 0;
    stack.push('MainMenu');
    jest.spyOn(CharGenManager, 'Init').mockImplementation(async () => {});
  });

  it("K1 ends on the chargen track, not the main menu track", async () => {
    mockGameState.GameKey = 'KOTOR';
    await CharGenManager.Start();
    const music = log.filter((l) => l.startsWith('music '));
    expect(music).toEqual(['music mus_theme_rep']);
    expect(audioEngine.areaMusicDayAudioEmitter.play).toHaveBeenLastCalledWith(true);
    expect(stack).toEqual(['CharGenClass']);
  });

  it("K1 starts the chargen track after the class screen opens", async () => {
    mockGameState.GameKey = 'KOTOR';
    await CharGenManager.Start();
    expect(log.indexOf('music mus_theme_rep')).toBeGreaterThan(log.indexOf('open CharGenClass'));
  });

  it("TSL keeps the main menu music playing", async () => {
    mockGameState.GameKey = 'TSL';
    await CharGenManager.Start();
    expect(log.filter((l) => l.startsWith('music '))).toEqual([]);
    expect(stack).toEqual(['CharGenClass']);
  });
});
