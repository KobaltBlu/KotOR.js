/**
 * A module that is not there: the load ends at the main menu.
 * @jest-environment node
 */
import '@engine/module';
import { afterEach, expect, it, jest } from '@jest/globals';
import { GameState } from '@engine/runtime/GameState';
import { Module } from '@engine/module/Module';
import { AudioEngine } from '@engine/audio/AudioEngine';
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';
import { EngineModeController } from '@engine/runtime/EngineModeController';

const KEYS = ['module', 'MenuManager', 'FadeOverlayManager', 'VideoManager', 'VideoEffectManager', 'GameObjectManager',
  'NWScript', 'controls', 'FactionManager', 'GameOverManager', 'isLoadingSave', 'loadingModule', 'Module'];
const kept = { ...GameState } as any;
afterEach(() => {
  jest.restoreAllMocks();
  for(const key of KEYS) (GameState as any)[key] = kept[key];
});

it('closes the load screen and goes to the main menu', async () => {
  const LoadScreen = {
    setLoadBackground: async () => {}, setProgress: () => {}, showLoadingMessage: async () => {}, open: () => {}, close: jest.fn(),
  };
  const QuitToMainMenu = jest.fn();
  const order: string[] = [];
  const VideoManager = {
    movieQueue: [] as string[], whenIdle: async () => {}, dropHeld: () => {},
    queueMovie(name: string){ this.movieQueue.push(name); },
    playMovieQueue(){ order.push(`play ${this.movieQueue.splice(0)}`); },
  };
  Object.assign(GameState as any, {
    module: undefined,
    MenuManager: { LoadScreen, ClearMenus: () => {}, LoadInGameMenus: async () => {} },
    FadeOverlayManager: { FadeOut: () => {} },
    VideoManager,
    VideoEffectManager: { SetVideoEffect: () => {} },
    GameObjectManager: {}, NWScript: { Reload: () => {} }, controls: { initKeys: () => {} },
    FactionManager: { Load: async () => {} }, GameOverManager: { QuitToMainMenu },
    Module, isLoadingSave: true, loadingModule: false,
  });
  for(const level of ['log', 'warn', 'error'] as const) jest.spyOn(console, level).mockImplementation(() => {});
  jest.spyOn(EngineModeController, 'SetEngineMode').mockImplementation((() => {}) as any);
  jest.spyOn(ModuleLoadCoordinator, 'UnloadModule').mockImplementation(() => {});
  jest.spyOn(AudioEngine, 'Unmute').mockImplementation(() => {});
  jest.spyOn(Module, 'GetModuleArchives').mockImplementation((async (): Promise<any[]> => { order.push('load'); return []; }) as any);
  await ModuleLoadCoordinator.LoadModule('nowhere', null, 'movie');
  // The movies on the way start first; the module loads behind them.
  expect(order).toEqual(['play movie', 'load']);
  expect(LoadScreen.close).toHaveBeenCalled();
  expect(QuitToMainMenu).toHaveBeenCalledTimes(1);
  expect([GameState.loadingModule, GameState.isLoadingSave, GameState.module]).toEqual([false, false, undefined]);
});
