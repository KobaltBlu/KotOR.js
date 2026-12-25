import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { ApplicationEnvironment } from '@core/enums/ApplicationEnvironment';
import { GameFileSystem, isMissingPathError } from '@core/filesystem/GameFileSystem';
import { ERFObject } from '@core/resource/ERFObject';
import { ResourceTypes } from '@core/resource/ResourceTypes';
import { ApplicationProfile } from '@core/utility/ApplicationProfile';

const slashes = (paths: string[]) => paths.map((p) => p.replace(/\\/g, '/')).sort();

// No game folder is bound, so anything that got past the memory folder would fail.
describe.each([ApplicationEnvironment.BROWSER, ApplicationEnvironment.ELECTRON])('memory folder (%s)', (env) => {
  const savedEnv = ApplicationProfile.ENV;
  beforeEach(() => {
    ApplicationProfile.ENV = env;
    GameFileSystem.mountMemoryFolder('guestgame');
  });
  afterEach(() => {
    GameFileSystem.unmountMemoryFolder('guestgame');
    ApplicationProfile.ENV = savedEnv;
  });

  it('writes, lists, reads and removes files without regard to case', async () => {
    const data = new Uint8Array([1, 2, 3]);
    expect(await GameFileSystem.writeFile('guestgame/PARTYTABLE.res', data)).toBe(true);
    data[0] = 9;
    expect(await GameFileSystem.exists('GuestGame\\partytable.RES')).toBe(true);
    expect([...await GameFileSystem.readFile('guestgame/partytable.res')]).toEqual([1, 2, 3]);
    expect(slashes(await GameFileSystem.readdir('guestgame'))).toEqual(['guestgame/PARTYTABLE.res']);
    await GameFileSystem.unlink('guestgame/partytable.res');
    expect(await GameFileSystem.exists('guestgame/partytable.res')).toBe(false);
    expect(await GameFileSystem.exists('guestgame')).toBe(true);
  });

  it('reports a file that is not there the way the disk does', async () => {
    const error = await GameFileSystem.readFile('guestgame/nothing.res').catch((e) => e);
    expect(isMissingPathError(error)).toBe(true);
  });

  it('leaves folders whose name only starts the same alone', () => {
    expect(GameFileSystem.memoryFolderFor('guestgame/a.res')).toBeDefined();
    expect(GameFileSystem.memoryFolderFor('guestgame2/a.res')).toBeUndefined();
    expect(GameFileSystem.memoryFolderFor('Saves/guestgame/a.res')).toBeUndefined();
  });

  it('holds an archive that opens by path', async () => {
    const erf = new ERFObject();
    erf.addResource('module', ResourceTypes.ifo, new Uint8Array([5, 6, 7]));
    await GameFileSystem.writeFile('guestgame/SAVEGAME.sav', erf.getExportBuffer());
    const opened = await new ERFObject('guestgame/SAVEGAME.sav').load();
    expect([...await opened.getResourceBufferByResRef('module', ResourceTypes.ifo)]).toEqual([5, 6, 7]);
  });
});
