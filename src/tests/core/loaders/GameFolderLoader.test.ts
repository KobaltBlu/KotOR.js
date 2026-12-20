/**
 * Override reads only what is looked up synchronously and registers the rest;
 * a stream folder listing can be kept for exactly one later reader.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import * as path from 'path';
import { GameFolderLoader } from '@core/loaders/GameFolderLoader';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { ResourceTypes } from '@core/resource/ResourceTypes';

afterEach(() => {
  jest.restoreAllMocks();
  GameFolderLoader.clearKeptListings();
});

describe('GameFolderLoader.loadOverride', () => {
  it('reads templates and 2DAs, registers everything else unread', async () => {
    jest.spyOn(GameFileSystem, 'readdir').mockResolvedValue([
      path.join('Override', 'p_bastila.utc'),
      path.join('Override', 'appearance.2da'),
      path.join('Override', 'pmbb01.tga'),
      path.join('Override', 'readme.unknownext'),
    ]);
    const readFile = jest.spyOn(GameFileSystem, 'readFile').mockResolvedValue(new Uint8Array([1, 2, 3]) as any);
    const setCache = jest.spyOn(ResourceLoader, 'setCache').mockImplementation(() => {});
    const register = jest.spyOn(ResourceLoader, 'registerOverrideFile').mockImplementation(() => {});

    await GameFolderLoader.loadOverride();

    expect(readFile.mock.calls.map((c) => c[0]).sort()).toEqual([
      path.join('Override', 'appearance.2da'),
      path.join('Override', 'p_bastila.utc'),
    ]);
    expect(setCache).toHaveBeenCalledTimes(2);
    expect(register).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith(ResourceTypes['tga'], 'pmbb01', path.join('Override', 'pmbb01.tga'));
  });
});

describe('GameFolderLoader stream listings', () => {
  const files = [path.join('StreamMusic', 'mus_theme.wav'), path.join('StreamMusic', 'notes.txt')];

  it('indexes the audio files it finds', async () => {
    jest.spyOn(GameFileSystem, 'readdir').mockResolvedValue(files);
    const setResource = jest.spyOn(ResourceLoader, 'setResource').mockImplementation(() => {});
    await GameFolderLoader.indexStreamAudio('StreamMusic');
    expect(setResource).toHaveBeenCalledWith(ResourceTypes['wav'], 'mus_theme', expect.objectContaining({ file: files[0] }));
  });

  it('a kept listing is handed out once, then the folder is read fresh', async () => {
    const readdir = jest.spyOn(GameFileSystem, 'readdir').mockResolvedValue(files);
    jest.spyOn(ResourceLoader, 'setResource').mockImplementation(() => {});

    await GameFolderLoader.indexStreamAudio('streammusic', { keepListing: true });
    expect(readdir).toHaveBeenCalledTimes(1);

    await expect(GameFolderLoader.takeListing('StreamMusic')).resolves.toEqual(files);
    expect(readdir).toHaveBeenCalledTimes(1);

    await GameFolderLoader.takeListing('StreamMusic');
    expect(readdir).toHaveBeenCalledTimes(2);
  });

  it('without keepListing nothing is kept', async () => {
    const readdir = jest.spyOn(GameFileSystem, 'readdir').mockResolvedValue(files);
    jest.spyOn(ResourceLoader, 'setResource').mockImplementation(() => {});
    await GameFolderLoader.indexStreamAudio('StreamMusic');
    await GameFolderLoader.takeListing('StreamMusic');
    expect(readdir).toHaveBeenCalledTimes(2);
  });

  it('whenStreamAudioIndexed waits for indexing still in progress', async () => {
    let finishWalk!: (files: string[]) => void;
    jest.spyOn(GameFileSystem, 'readdir').mockReturnValue(new Promise((resolve) => { finishWalk = resolve; }));
    const setResource = jest.spyOn(ResourceLoader, 'setResource').mockImplementation(() => {});

    const indexing = GameFolderLoader.indexStreamAudio('StreamWaves');
    expect(GameFolderLoader.isIndexingStreamAudio).toBe(true);

    let waited = false;
    const wait = GameFolderLoader.whenStreamAudioIndexed().then(() => { waited = true; });
    await Promise.resolve();
    expect(waited).toBe(false);

    finishWalk(files);
    await indexing;
    await wait;
    expect(waited).toBe(true);
    expect(setResource).toHaveBeenCalled();
    expect(GameFolderLoader.isIndexingStreamAudio).toBe(false);
  });

  it('a failed walk is not kept', async () => {
    const readdir = jest.spyOn(GameFileSystem, 'readdir')
      .mockRejectedValueOnce(new Error('missing'))
      .mockResolvedValue(files);
    await expect(GameFolderLoader.indexStreamAudio('StreamVoice', { keepListing: true })).rejects.toThrow('missing');
    await expect(GameFolderLoader.takeListing('StreamVoice')).resolves.toEqual(files);
    expect(readdir).toHaveBeenCalledTimes(2);
  });
});
