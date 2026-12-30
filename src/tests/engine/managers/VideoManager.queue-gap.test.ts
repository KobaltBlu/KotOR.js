/**
 * @jest-environment node
 *
 * Between queued movies the engine stays in movie mode, so the gap while the
 * next one loads draws black instead of a GUI frame with the cursor on it.
 * The last movie in the queue hands the previous mode back.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/video/BIKObject", () => ({ BIKObject: class { stop() {} dispose() {} async play() {} } }));
jest.mock("@engine/audio/AudioEngine", () => ({ AudioEngine: { SetSoundMode: (...args: unknown[]) => soundMode(...args), engines: [] as unknown[] } }));
jest.mock("@engine/games/kotor/menu/MainMovies", () => ({ MainMovies: { setMovieShown: () => {} } }));
const restore = jest.fn();
const soundMode = jest.fn();
const setMode = jest.fn();
jest.mock("@engine/runtime/GameState", () => ({ GameState: { Mode: 0 } }));
jest.mock("@engine/runtime/EngineModeController", () => ({ EngineModeController: { RestoreEnginePlayMode: () => restore(), SetEngineMode: (mode: number) => setMode(mode) } }));

import { VideoManager } from "@engine/managers/VideoManager";
import { GameState } from "@engine/runtime/GameState";
import { setMultiplayerRole } from "@engine/multiplayer/multiplayerRole";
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

  it("hands back to the load screen when a module is still loading behind it", async () => {
    (GameState as any).loadingModule = true;
    VideoManager.queueMovie("only", true);
    await VideoManager.playMovieQueue();
    (GameState as any).Mode = EngineMode.MOVIE;
    VideoManager.skipMovie();
    (GameState as any).loadingModule = false;
    expect(restore).not.toHaveBeenCalled();
    expect(setMode).toHaveBeenLastCalledWith(EngineMode.LOADING);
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

  describe("while a player is still loading the area", () => {
    let holds: boolean;
    const music = jest.fn();
    beforeEach(() => {
      holds = true;
      music.mockClear();
      setMultiplayerRole("host", { movies: { holds: () => holds, started: () => {}, ended: () => undefined, skip: () => false, notice: () => "" } });
      VideoManager.queueMovie("a", true);
      VideoManager.queueMovie("b", true);
      void VideoManager.playScriptQueue(true, music);
      void VideoManager.playScriptMovie("c");
    });
    afterEach(() => setMultiplayerRole("single"));

    it("holds a script's movies, and what comes after them, and then plays them all in order", async () => {
      let done = false;
      void VideoManager.whenIdle().then(() => { done = true; });
      await Promise.resolve();
      expect([VideoManager.isMoviePlaying(), done]).toEqual([false, false]);
      expect(music).not.toHaveBeenCalled();
      holds = false;
      expect(VideoManager.playHeld()).toBe(true);
      expect(music).toHaveBeenCalledTimes(1);
      const seen: string[] = [];
      while(VideoManager.currentMovie){
        seen.push(VideoManager.currentMovie.name);
        VideoManager.skipMovie();
        await Promise.resolve();
      }
      await Promise.resolve();
      expect([seen, done]).toEqual([["a", "b", "c"], true]);
      expect(VideoManager.playHeld()).toBe(false);
    });

    it("forgets them when the area is gone, so nothing waits for them", async () => {
      VideoManager.dropHeld();
      await VideoManager.whenIdle();
      expect(VideoManager.playHeld()).toBe(false);
      expect(VideoManager.isMoviePlaying()).toBe(false);
    });
  });

  it("keeps the music for a script's movie only when asked", () => {
    for(const [keepMusic, arg] of [[undefined, 0], [true, 1]] as const){
      soundMode.mockClear();
      void VideoManager.playScriptMovie("a", keepMusic);
      expect(soundMode.mock.calls[0][1]).toBe(arg);
      VideoManager.skipMovie();
    }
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
