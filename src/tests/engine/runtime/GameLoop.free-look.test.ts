/**
 * @jest-environment node
 *
 * Looking around freely still spots enemies and mines, and shows the pause box.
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

beforeEach(() => {
  calls.length = 0;
  Object.assign(GameState as any, {
    State: EngineState.PAUSED,
    scene_cursor_holder: {},
    lightFocus: { set: () => {} },
    MenuManager: { activeModals: [] },
    PartyManager: { getCurrentPlayer: (): undefined => undefined },
    windManager: { update: () => {} },
    CameraShakeManager: { update: () => {} },
    GameObjectManager: { TickSelectableObjects: (delta: number) => { calls.push(`look for targets ${delta}`); } },
  });
});

describe("GameLoop free look", () => {
  it("looks for targets, lets a held auto-pause run on and shows the pause box", () => {
    GameLoop.UpdateFreeLook(0.25);
    expect(calls).toEqual(["held pause 0.25", "look for targets 0.25", "pause box"]);
  });
});
