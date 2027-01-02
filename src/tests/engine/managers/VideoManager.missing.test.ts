/**
 * @jest-environment node
 *
 * A movie that is not on the disc is passed over, and one skipped while it is
 * still loading is over: neither may leave a movie frame covering the screen.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const missing = new Set<string>();
let hold: Promise<void> | undefined;
jest.mock("@engine/video/BIKObject", () => ({
  BIKObject: class {
    stop() {}
    dispose() {}
    async play(name: string, onComplete: () => void) {
      await (hold ?? Promise.resolve());
      if(missing.has(name)) onComplete();
    }
  },
}));
jest.mock("@engine/audio/AudioEngine", () => ({ AudioEngine: { SetSoundMode: () => {}, engines: [] as unknown[] } }));
jest.mock("@engine/games/kotor/menu/MainMovies", () => ({ MainMovies: { setMovieShown: () => {} } }));
jest.mock("@engine/runtime/GameState", () => ({ GameState: { Mode: 0 } }));
jest.mock("@engine/runtime/EngineModeController", () => ({ EngineModeController: { RestoreEnginePlayMode: () => {}, SetEngineMode: () => {} } }));

import { VideoManager } from "@engine/managers/VideoManager";

describe("VideoManager and movies that never start", () => {
  beforeEach(() => {
    missing.clear();
    hold = undefined;
    VideoManager.movieQueue = [];
    VideoManager.movieFrame.visible = false;
  });

  it("leaves the screen clear after a missing movie", async () => {
    missing.add("5_9");
    VideoManager.queueMovie("05_8C", true);
    VideoManager.queueMovie("5_9", true);
    await VideoManager.playMovieQueue();
    expect(VideoManager.movieFrame.visible).toBe(true);
    VideoManager.skipMovie();
    await VideoManager.whenIdle();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(VideoManager.isPlaying).toBe(false);
    expect(VideoManager.movieFrame.visible).toBe(false);
  });

  it("goes on to the movie after a missing one", async () => {
    missing.add("5_9");
    VideoManager.queueMovie("5_9", true);
    VideoManager.queueMovie("next", true);
    await VideoManager.playMovieQueue();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(VideoManager.currentMovie?.name).toBe("next");
    expect(VideoManager.movieFrame.visible).toBe(true);
    VideoManager.skipMovie();
  });

  it("leaves the screen clear when a movie is skipped while it loads", async () => {
    let loaded = () => {};
    hold = new Promise((resolve) => { loaded = resolve; });
    VideoManager.queueMovie("slow", true);
    const started = VideoManager.playMovieQueue();
    VideoManager.skipMovie();
    loaded();
    await started;
    expect(VideoManager.movieFrame.visible).toBe(false);
  });
});
