/**
 * @jest-environment node
 *
 * GameFileSystem.exists answers false for a missing path without logging: an
 * override probe misses for every sound loaded from the base data, and each
 * miss used to print a NotFoundError. Other failures are still logged.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from '@jest/globals';

const named = (name: string) => Object.assign(new Error(name), { name });

class FakeDirHandle {
  kind = 'directory' as const;
  dirs = new Map<string, FakeDirHandle>();
  fail?: Error;
  constructor(public name: string) {}
  async getFileHandle(_name: string): Promise<never> {
    throw this.fail ?? named('NotFoundError');
  }
  async getDirectoryHandle(name: string){
    const d = this.dirs.get(name);
    if(!d) throw named('NotFoundError');
    return d;
  }
  async *values(){ yield* this.dirs.values(); }
}

let GameFileSystem: typeof import('@core/filesystem/GameFileSystem').GameFileSystem;
let isMissingPathError: typeof import('@core/filesystem/GameFileSystem').isMissingPathError;
let ApplicationProfile: typeof import('@core/utility/ApplicationProfile').ApplicationProfile;
let root: FakeDirHandle;
let override: FakeDirHandle;

beforeAll(async () => {
  ({ GameFileSystem, isMissingPathError } = await import('@core/filesystem/GameFileSystem'));
  ({ ApplicationProfile } = await import('@core/utility/ApplicationProfile'));
});

beforeEach(() => {
  root = new FakeDirHandle('');
  override = new FakeDirHandle('override');
  root.dirs.set('override', override);
  (ApplicationProfile as any).ENV = 'BROWSER';
  (ApplicationProfile as any).directoryHandle = root;
  GameFileSystem.directoryCache.clear();
  GameFileSystem.directoryInflight.clear();
  GameFileSystem.invalidateReadCaches();
});

afterEach(() => jest.restoreAllMocks());

describe('GameFileSystem.exists', () => {
  test('a missing file is false and logs nothing', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    expect(await GameFileSystem.exists('override/dr_metal_open.wav')).toBe(false);
    expect(error).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  test('other failures are still logged', async () => {
    override.fail = named('NotAllowedError');
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    expect(await GameFileSystem.exists('override/dr_metal_open.wav')).toBe(false);
    expect(error).toHaveBeenCalledTimes(1);
  });
});

describe('isMissingPathError', () => {
  test.each([
    [named('NotFoundError'), true],
    [named('TypeMismatchError'), true],
    [Object.assign(new Error('x'), { code: 'ENOENT' }), true],
    [Object.assign(new Error('x'), { code: 'ENOTDIR' }), true],
    [named('NotAllowedError'), false],
    [Object.assign(new Error('x'), { code: 'EACCES' }), false],
    [undefined, false],
  ])('%p → %p', (e, missing) => {
    expect(isMissingPathError(e)).toBe(missing);
  });
});
