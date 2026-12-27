/**
 * @jest-environment node
 *
 * A movie stands still while the window is not the active one. TSL then goes
 * on from the same frame; K1 plays the movie again from its beginning.
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const mockPlayed: string[] = [];
const mockUpdates = jest.fn();
const mockHold = jest.fn();
let mockEnd: () => void;
jest.mock("@engine/video/BIKObject", () => ({ BIKObject: class {
  isPlaying = false;
  stop() { this.isPlaying = false; }
  dispose() {}
  update() { mockUpdates(); }
  getCurrentFrame(): unknown { return null; }
  async play(name: string, onEnd: () => void) { mockPlayed.push(name); mockEnd = onEnd; this.isPlaying = true; }
} }));
jest.mock("@engine/audio/AudioEngine", () => ({ AudioEngine: { SetSoundMode: () => {}, HoldAllSounds: (hold: boolean) => mockHold(hold), engines: [] as unknown[] } }));
jest.mock("@engine/games/kotor/menu/MainMovies", () => ({ MainMovies: { setMovieShown: () => {} } }));
jest.mock("@engine/runtime/GameState", () => ({ GameState: { Mode: 0 } }));
jest.mock("@engine/runtime/EngineModeController", () => ({ EngineModeController: { RestoreEnginePlayMode: () => {}, SetEngineMode: () => {} } }));

import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { VideoManager } from "@engine/managers/VideoManager";
import { GameState } from "@engine/runtime/GameState";

describe("a movie while the window is inactive", () => {
  let finished: jest.Mock;
  beforeEach(async () => {
    VideoManager.stopMovie();
    mockPlayed.length = 0;
    mockUpdates.mockClear();
    mockHold.mockClear();
    finished = jest.fn();
    VideoManager.queueMovie("one", true);
    VideoManager.queueMovie("two", true);
    await VideoManager.playMovieQueue(finished);
  });

  it.each([
    [GameEngineType.TSL, ["one"]],
    [GameEngineType.KOTOR, ["one", "one"]],
  ])("holds, then carries on (%s)", async (game, played) => {
    (GameState as any).GameKey = game;
    VideoManager.holdForFocus(true);
    VideoManager.update(0.1);
    expect(mockUpdates).not.toHaveBeenCalled();
    VideoManager.holdForFocus(false);
    await Promise.resolve();
    expect(mockHold.mock.calls).toEqual([[true], [false]]);
    expect(mockPlayed).toEqual(played);
    VideoManager.update(0.1);
    expect(mockUpdates).toHaveBeenCalledTimes(1);

    // The rest of the queue follows as before.
    mockEnd();
    await Promise.resolve();
    expect(mockPlayed).toEqual([...played, "two"]);
    mockEnd();
    expect(finished).toHaveBeenCalledTimes(1);
  });

  it("lets the sound go again when the movie is skipped while held", () => {
    VideoManager.holdForFocus(true);
    VideoManager.skipMovie();
    expect(mockHold.mock.calls).toEqual([[true], [false]]);
  });
});
