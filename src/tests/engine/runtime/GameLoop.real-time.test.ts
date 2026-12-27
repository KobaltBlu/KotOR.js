/**
 * @jest-environment node
 *
 * The autosave timer and the check on fallen party members run on real time
 * whatever the game is doing, a movie or a load included.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const timer = jest.fn();
const fallen = jest.fn();

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/audio", () => ({ AudioEngine: {} }));
jest.mock("@engine/loaders", () => ({ TextureLoader: { queue: [] as unknown[] } }));
jest.mock("@engine/save/ModuleSaveTable", () => ({ ModuleSaveTable: { updateAutoSaveTimer: (delta: number) => timer(delta) } }));
jest.mock("@engine/runtime/UpdateLoopSchedule", () => ({ runUpdateTick: (tick: () => void) => tick() }));
jest.mock("@engine/debug/GameDebuggerBridge", () => ({ GameDebuggerBridge: { tryUpdateWhileHalted: () => false } }));
jest.mock("@engine/managers", () => ({ AutoPauseManager: {} }));
jest.mock("@engine/runtime/EngineModeController", () => ({ EngineModeController: {} }));
jest.mock("@engine/runtime/GameStateEvents", () => ({ GameStateEvents: { processEventListener: () => {} } }));
jest.mock("@engine/runtime/skipIntroOption", () => ({ shouldSkipIntro: () => false }));
jest.mock("@engine/render/gpu/GpuOdysseyModel", () => ({ GpuOdysseyModel: { flushPoses: () => {}, deferPoses: true } }));
jest.mock("@engine/render/worldMatrix", () => ({ flushWorldMatrices: () => {}, flushWorldRoots: () => {} }));
jest.mock("@engine/gui/guiMatrix", () => ({ flushGuiMatrices: () => {} }));
jest.mock("@engine/render/gpu/GpuAreaView", () => ({ GpuAreaView: { present: () => {} } }));

import { GameLoop } from "@engine/runtime/GameLoop";
import { GameState } from "@engine/runtime/GameState";
import { EngineMode } from "@engine/enums/engine/EngineMode";

beforeEach(() => {
  timer.mockClear();
  fallen.mockClear();
  Object.assign(GameState as any, {
    Mode: EngineMode.MOVIE, module: undefined, loadingModule: false,
    stats: { begin: () => {}, end: () => {} }, clock: { update: () => {}, getDelta: () => 0.25 },
    controls: { Update: () => {} }, scene_cursor_holder: {}, MenuManager: {},
    VideoManager: { isMoviePlaying: () => true, update: () => {} },
    GameOverManager: { TempDeathUpdate: fallen },
  });
});

describe("GameLoop real time", () => {
  it("counts behind a movie while a module is up or loading, and not without a game", () => {
    GameLoop.Update();
    expect(timer).not.toHaveBeenCalled();
    (GameState as any).loadingModule = true;
    GameLoop.Update();
    Object.assign(GameState as any, { loadingModule: false, module: {} });
    GameLoop.Update();
    expect(timer.mock.calls).toEqual([[0.25], [0.25]]);
    expect(fallen).toHaveBeenCalledTimes(2);
  });
});
