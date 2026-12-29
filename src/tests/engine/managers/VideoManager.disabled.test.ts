/**
 * The INI's Disable Movies: nothing plays or counts as seen, and whatever
 * waits for the movies goes on.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockPlay = jest.fn(async () => {});
const mockShown = jest.fn();
let mockDisabled: string | undefined;
jest.mock('@engine/video/BIKObject', () => ({ BIKObject: class { stop() {} dispose() {} play() { return mockPlay(); } } }));
jest.mock('@engine/audio/AudioEngine', () => ({ AudioEngine: { SetSoundMode: () => {}, engines: [] as unknown[] } }));
jest.mock('@engine/games/kotor/menu/MainMovies', () => ({ MainMovies: { setMovieShown: () => mockShown() } }));
jest.mock('@engine/runtime/GameState', () => ({ GameState: {
  Mode: 0,
  iniConfig: { getProperty: (key: string) => key === 'Game Options.Disable Movies' ? mockDisabled : undefined },
} }));
jest.mock('@engine/runtime/EngineModeController', () => ({ EngineModeController: { RestoreEnginePlayMode: () => {}, SetEngineMode: () => {} } }));

import { VideoManager } from '@engine/managers/VideoManager';

describe('Disable Movies', () => {
  beforeEach(() => { mockPlay.mockClear(); mockShown.mockClear(); });

  it('skips every kind of movie and still says when it is done', async () => {
    mockDisabled = '1';
    const done = jest.fn();
    VideoManager.queueMovie('intro', true);
    await VideoManager.playMovieQueue(done);
    await VideoManager.playScriptMovie('scene');
    await VideoManager.playMovie('picked', true, done);
    expect(done).toHaveBeenCalledTimes(2);
    expect([mockPlay.mock.calls.length, mockShown.mock.calls.length]).toEqual([0, 0]);
    expect(VideoManager.isMoviePlaying()).toBe(false);
  });

  it.each([undefined, '0'])('plays them when it is %s', async (value) => {
    mockDisabled = value;
    await VideoManager.playScriptMovie('scene');
    expect([mockPlay.mock.calls.length, mockShown.mock.calls.length]).toEqual([1, 1]);
    VideoManager.skipMovie();
  });
});
