/**
 * Two save files are absent by design and must not log errors: a new game has
 * no repute.fac until its first module save (factions come from repute.2da),
 * and only the PC autosave carries pifo.ifo.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';

const named = (name: string) => Object.assign(new Error(name), { name });

jest.mock('@core/filesystem/GameFileSystem', () => {
  const actual = jest.requireActual('@core/filesystem/GameFileSystem') as any;
  return {
    ...actual,
    GameFileSystem: {
      exists: jest.fn(async () => false),
      readFile: jest.fn(async () => { throw named('NotFoundError'); }),
    },
  };
});

import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { FactionManager } from '@engine/managers/FactionManager';
import { SaveGame } from '@engine/save/SaveGame';

afterEach(() => jest.restoreAllMocks());

describe('FactionManager.Load', () => {
  it('uses repute.2da without an error when repute.fac is absent', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const defaults = jest.spyOn(FactionManager, 'Load2DA').mockImplementation(() => {});
    await FactionManager.Load();
    expect(defaults).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
  });
});

describe('SaveGame.loadPIFO', () => {
  it('a save without pifo.ifo loads quietly', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const save = Object.create(SaveGame.prototype) as SaveGame;
    (save as any).directory = 'Saves/000002 - Game1';
    await save.loadPIFO();
    expect(save.pifo).toBeUndefined();
    expect(error).not.toHaveBeenCalled();
  });

  it('other read failures are still logged', async () => {
    (GameFileSystem.readFile as jest.Mock<any>).mockImplementationOnce(async () => { throw named('NotAllowedError'); });
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const save = Object.create(SaveGame.prototype) as SaveGame;
    (save as any).directory = 'Saves/000002 - Game1';
    await save.loadPIFO();
    expect(error).toHaveBeenCalledTimes(1);
  });
});
