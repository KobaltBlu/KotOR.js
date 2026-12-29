/**
 * Loading the last save again from the debug panel closes the running area
 * first, as quick load does. Otherwise it keeps running while the save loads,
 * and an autosave made on entering an area stores the old area in the new game.
 * @jest-environment node
 */
import "@engine/module";
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

// The app draws its loading screen as soon as it is imported.
jest.mock("@apps/game/KotOR", () => ({
  SaveGame: (jest.requireActual("@engine/save/SaveGame") as any).SaveGame,
  GameEngineType: (jest.requireActual("@core/enums/engine/GameEngineType") as any).GameEngineType,
}));
jest.mock("@apps/game/GameInitializer", () => ({ GameInitializer: {} }));

const stored = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (key: string) => stored.get(key) ?? null,
  setItem: (key: string, value: string) => { stored.set(key, value); },
};

import { AppState } from "@apps/game/states/AppState";
import { GameState } from "@engine/runtime/GameState";
import { SaveGame } from "@engine/save/SaveGame";
import { lastLoadedSaveKey } from "@engine/save/lastLoadedSave";

const FOLDER = "000002 - Game1";

describe("loading the last save again", () => {
  const state = GameState as any;
  const before = { module: state.module, menus: state.MenuManager, saves: SaveGame.saves };
  let steps: string[];

  beforeEach(() => {
    steps = [];
    state.MenuManager = { ClearMenus: () => {} };
    state.module = { dispose: () => { steps.push("area closed"); } };
    SaveGame.saves = [{
      folderName: FOLDER, getIsQuickSave: () => false,
      load: async () => { steps.push(state.module ? "load beside the old area" : "load"); },
    }] as any;
    localStorage.setItem(lastLoadedSaveKey(state.GameKey), FOLDER);
  });

  afterEach(() => {
    state.module = before.module;
    state.MenuManager = before.menus;
    SaveGame.saves = before.saves;
    stored.clear();
    jest.restoreAllMocks();
  });

  it("closes the running area first", async () => {
    AppState.reloadLastSave();
    await new Promise((done) => setImmediate(done));
    expect(steps).toEqual(["area closed", "load"]);
  });

  it("leaves the running area alone when no save was loaded", async () => {
    stored.clear();
    AppState.reloadLastSave();
    await new Promise((done) => setImmediate(done));
    expect(steps).toEqual([]);
    expect(state.module).toBeDefined();
  });
});
