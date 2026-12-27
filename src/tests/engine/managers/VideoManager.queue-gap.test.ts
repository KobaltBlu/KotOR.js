/**
 * @jest-environment node
 *
 * Between queued movies the engine stays in movie mode, so the gap while the
 * next one loads draws black instead of a GUI frame with the cursor on it.
 * The last movie in the queue hands the previous mode back.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/video/BIKObject", () => ({ BIKObject: class { stop() {} dispose() {} async play() {} } }));
jest.mock("@engine/audio/AudioEngine", () => ({ AudioEngine: { SetSoundMode: () => {}, engines: [] as unknown[] } }));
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

  it("stays in movie mode while more movies are queued", async () => {
    VideoManager.queueMovie("first", true);
    VideoManager.queueMovie("next", true);
    await VideoManager.playMovieQueue();
    VideoManager.skipMovie();
    expect(restore).not.toHaveBeenCalled();
    expect(VideoManager.currentMovie?.name).toBe("next");
    VideoManager.skipMovie();
    expect(restore).toHaveBeenCalledTimes(1);
  });

  it("plays a script's movies one after the other, and then says it is done", async () => {
    let done = false;
    void VideoManager.playScriptMovie("a");
    void VideoManager.playScriptMovie("b");
    VideoManager.queueMovie("c", true);
    void VideoManager.playMovieQueue();
    void VideoManager.whenIdle().then(() => { done = true; });
    const seen: string[] = [];
    while(VideoManager.currentMovie){
      seen.push(VideoManager.currentMovie.name);
      VideoManager.skipMovie();
      await Promise.resolve();
    }
    await Promise.resolve();
    expect(seen).toEqual(["a", "b", "c"]);
    expect(done).toBe(true);
  });

  it("keeps each movie's own skip setting, and skips the whole queue unless told otherwise", async () => {
    const start = async (separate: boolean) => {
      for(const [name, skippable] of [["one", true], ["two", false], ["three", true]] as const) VideoManager.queueMovie(name, skippable);
      await VideoManager.playMovieQueue(undefined, separate);
    };
    await start(true);
    VideoManager.skipMovie();
    expect(VideoManager.currentMovie?.name).toBe("two");
    VideoManager.skipMovie();
    expect(VideoManager.currentMovie?.name).toBe("two");
    VideoManager.stopMovie();
    await VideoManager.playNextMovie();
    VideoManager.skipMovie();
    expect(VideoManager.isMoviePlaying()).toBe(false);

    await start(false);
    VideoManager.skipMovie();
    expect(VideoManager.isMoviePlaying()).toBe(false);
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
