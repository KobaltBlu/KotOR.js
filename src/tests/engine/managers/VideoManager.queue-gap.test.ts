/**
 * @jest-environment node
 *
 * Between queued movies the engine stays in movie mode, so the gap while the
 * next one loads draws black instead of a GUI frame with the cursor on it.
 * The last movie in the queue hands the previous mode back.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/video/BIKObject", () => ({ BIKObject: class { stop() {} dispose() {} } }));
jest.mock("@engine/audio/AudioEngine", () => ({ AudioEngine: { SetSoundMode: () => {} } }));
jest.mock("@engine/games/kotor/menu/MainMovies", () => ({ MainMovies: { setMovieShown: () => {} } }));
const restore = jest.fn();
jest.mock("@engine/runtime/GameState", () => ({ GameState: { Mode: 0 } }));
jest.mock("@engine/runtime/EngineModeController", () => ({ EngineModeController: { RestoreEnginePlayMode: () => restore() } }));

import { VideoManager } from "@engine/managers/VideoManager";
import { GameState } from "@engine/runtime/GameState";
import { EngineMode } from "@engine/enums/engine/EngineMode";

describe("VideoManager between queued movies", () => {
  beforeEach(() => {
    restore.mockClear();
    (GameState as any).Mode = EngineMode.MOVIE;
    (GameState as any).loadingBehindIntro = false;
    VideoManager.movieQueue = [];
    (VideoManager as any).movieFrame = { visible: true };
  });

  it("stays in movie mode while more movies are queued", () => {
    VideoManager.movieQueue = [{ name: "next", skippable: true }];
    VideoManager.stopMovie();
    expect(restore).not.toHaveBeenCalled();
  });

  it("restores the previous mode after the last movie", () => {
    VideoManager.stopMovie();
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it("stays in movie mode when the intro is skipped before the menus have loaded", () => {
    GameState.loadingBehindIntro = true;
    VideoManager.currentMovie = { name: "legal", skippable: true };
    VideoManager.skipMovie();
    expect(restore).not.toHaveBeenCalled();
  });
});
