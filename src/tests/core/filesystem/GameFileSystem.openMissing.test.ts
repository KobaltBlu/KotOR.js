/**
 * @jest-environment node
 *
 * A file that is not there makes GameFileSystem.open throw a NotFoundError, so
 * optional archives (a TSL module's .mod, a module without _s.rim) load
 * quietly instead of logging an error on every module load.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from '@jest/globals';

const named = (name: string) => Object.assign(new Error(name), { name });

class FakeDirHandle {
  kind = 'directory' as const;
  dirs = new Map<string, FakeDirHandle>();
  constructor(public name: string) {}
  async getFileHandle(_name: string): Promise<never> { throw named('NotFoundError'); }
  async getDirectoryHandle(name: string){
    const d = this.dirs.get(name);
    if(!d) throw named('NotFoundError');
    return d;
  }
  async *values(){ yield* this.dirs.values(); }
}

let GameFileSystem: typeof import('@core/filesystem/GameFileSystem').GameFileSystem;
let isMissingPathError: typeof import('@core/filesystem/GameFileSystem').isMissingPathError;
let ERFObject: typeof import('@core/resource/ERFObject').ERFObject;
let RIMObject: typeof import('@core/resource/RIMObject').RIMObject;
let ApplicationProfile: typeof import('@core/utility/ApplicationProfile').ApplicationProfile;

beforeAll(async () => {
  ({ GameFileSystem, isMissingPathError } = await import('@core/filesystem/GameFileSystem'));
  ({ ERFObject } = await import('@core/resource/ERFObject'));
  ({ RIMObject } = await import('@core/resource/RIMObject'));
  ({ ApplicationProfile } = await import('@core/utility/ApplicationProfile'));
});

beforeEach(() => {
  const root = new FakeDirHandle('');
  root.dirs.set('modules', new FakeDirHandle('modules'));
  (ApplicationProfile as any).ENV = 'BROWSER';
  (ApplicationProfile as any).directoryHandle = root;
  GameFileSystem.directoryCache.clear();
  GameFileSystem.directoryInflight.clear();
  GameFileSystem.invalidateReadCaches();
  GameFileSystem.browserReadCaching = false;
});

afterEach(() => jest.restoreAllMocks());

describe('missing files', () => {
  test.each([false, true])('open throws a NotFoundError (read caching %p)', async (caching) => {
    GameFileSystem.browserReadCaching = caching;
    const err = await GameFileSystem.open('modules/001EBO.mod').catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(isMissingPathError(err)).toBe(true);
    GameFileSystem.browserReadCaching = false;
  });

  test('a missing directory is a NotFoundError too', async () => {
    const err = await GameFileSystem.open('lips/001EBO_loc.mod').catch((e) => e);
    expect(isMissingPathError(err)).toBe(true);
  });

  test('an absent .mod loads empty without logging', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const erf = await new ERFObject('modules/001EBO.mod').load();
    expect(erf.keyList).toEqual([]);
    expect(error).not.toHaveBeenCalled();
  });

  test('an absent _s.rim still rejects, without logging', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(new RIMObject('modules/001EBO_s.rim').load()).rejects.toThrow();
    expect(error).not.toHaveBeenCalled();
  });
});
