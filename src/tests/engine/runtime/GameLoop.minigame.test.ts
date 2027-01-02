/**
 * @jest-environment node
 *
 * A game that ends during a minigame still returns to the main menu.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const calls: string[] = [];

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/audio", () => ({ AudioEngine: {} }));
jest.mock("@engine/loaders", () => ({ TextureLoader: { queue: [] as unknown[] } }));
jest.mock("@engine/save/ModuleSaveTable", () => ({ ModuleSaveTable: {} }));
jest.mock("@engine/runtime/UpdateLoopSchedule", () => ({}));
jest.mock("@engine/debug/GameDebuggerBridge", () => ({}));
jest.mock("@engine/managers", () => ({ AutoPauseManager: {
  UpdatePendingPause: (delta: number) => { calls.push(`held pause ${delta}`); },
  syncPauseOverlay: () => { calls.push("pause box"); },
} }));
jest.mock("@engine/runtime/EngineModeController", () => ({ EngineModeController: {} }));
jest.mock("@engine/runtime/GameStateEvents", () => ({ GameStateEvents: {} }));
jest.mock("@engine/runtime/skipIntroOption", () => ({ shouldSkipIntro: () => false }));
jest.mock("@engine/render/gpu/GpuOdysseyModel", () => ({ GpuOdysseyModel: {} }));
jest.mock("@engine/render/worldMatrix", () => ({ flushWorldMatrices: () => {} }));
jest.mock("@engine/gui/guiMatrix", () => ({ flushGuiMatrices: () => {} }));
jest.mock("@engine/render/gpu/GpuAreaView", () => ({ GpuAreaView: {} }));

import { GameLoop } from "@engine/runtime/GameLoop";
import { GameState } from "@engine/runtime/GameState";
import { EngineState } from "@engine/enums/engine/EngineState";

const loaded = {
  area: {},
  tick: () => { calls.push("world"); },
  tickPaused: () => { calls.push("world held"); },
};

beforeEach(() => {
  calls.length = 0;
  Object.assign(GameState as any, {
    State: EngineState.RUNNING,
    module: loaded,
    lightFocus: { set: () => {} },
    viewportFrustum: { setFromProjectionMatrix: () => {} },
    MenuManager: { activeModals: [{}] },
    PartyManager: { getCurrentPlayer: (): undefined => undefined },
    windManager: { update: () => {} },
    CameraShakeManager: { update: () => {} },
    GameOverManager: { UpdateDeathSequence: (delta: number) => { calls.push(`game over ${delta}`); } },
  });
  jest.spyOn(GameLoop, "updateTime").mockImplementation(() => undefined);
});

describe("GameLoop minigame", () => {
  it("counts down the end of the game while the death message is up", () => {
    GameLoop.UpdateMinigame(0.25);
    expect(calls).toEqual(["game over 0.25", "world held", "pause box"]);
  });

  it("stops the frame once the return to the main menu has unloaded the module", () => {
    (GameState as any).GameOverManager.UpdateDeathSequence = () => { (GameState as any).module = undefined; };
    GameLoop.UpdateMinigame(0.25);
    expect(calls).toEqual([]);
  });
});
