/**
 * @jest-environment node
 *
 * A menu moved after the frame's GUI update (a bark started by a script runs
 * after the menus update) must draw where it now is. Without a GUI flush
 * before the draw, the first bark showed for a frame at the screen centre.
 */
import { describe, expect, it, jest } from "@jest/globals";

const order: string[] = [];

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/audio", () => ({ AudioEngine: {} }));
jest.mock("@engine/loaders", () => ({ TextureLoader: {} }));
jest.mock("@engine/save/ModuleSaveTable", () => ({ ModuleSaveTable: {} }));
jest.mock("@engine/runtime/UpdateLoopSchedule", () => ({}));
jest.mock("@engine/debug/GameDebuggerBridge", () => ({ GameDebuggerBridge: {} }));
jest.mock("@engine/managers", () => ({ AutoPauseManager: {} }));
jest.mock("@engine/runtime/EngineModeController", () => ({ EngineModeController: {} }));
jest.mock("@engine/runtime/GameStateEvents", () => ({ GameStateEvents: {} }));
jest.mock("@engine/runtime/skipIntroOption", () => ({ shouldSkipIntro: () => false }));
jest.mock("@engine/render/gpu/GpuOdysseyModel", () => ({ GpuOdysseyModel: { flushPoses: () => {}, deferPoses: true } }));
jest.mock("@engine/render/worldMatrix", () => ({ flushWorldMatrices: () => order.push('world'), flushWorldRoots: () => order.push('world') }));
jest.mock("@engine/gui/guiMatrix", () => ({ flushGuiMatrices: () => order.push('gui') }));
jest.mock("@engine/render/gpu/GpuAreaView", () => ({ GpuAreaView: { present: () => order.push('draw') } }));

import { GameLoop } from "@engine/runtime/GameLoop";

describe("GameLoop.present", () => {
  it("settles GUI transforms before the draw", () => {
    order.length = 0;
    GameLoop.present();
    expect(order).toContain('gui');
    expect(order.indexOf('gui')).toBeLessThan(order.indexOf('draw'));
  });
});
