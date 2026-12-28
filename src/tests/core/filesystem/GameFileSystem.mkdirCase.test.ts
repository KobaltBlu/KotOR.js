/**
 * @jest-environment node
 *
 * Steam's K1 comes with a lowercase "saves" folder while the game writes to
 * "Saves". Where folder names are case-sensitive, those must stay one folder.
 */
import { beforeEach, expect, jest, test } from '@jest/globals';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { ApplicationProfile } from '@core/utility/ApplicationProfile';

class Dir {
  kind = 'directory' as const;
  dirs = new Map<string, Dir>();
  constructor(public name: string) {}
  async getDirectoryHandle(name: string, options: { create?: boolean } = {}) {
    if (!this.dirs.has(name)) {
      if (!options.create) throw new DOMException('missing', 'NotFoundError');
      this.dirs.set(name, new Dir(name));
    }
    return this.dirs.get(name)!;
  }
  async *values() { yield* this.dirs.values(); }
}

let root: Dir;

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  root = new Dir('swkotor');
  root.dirs.set('saves', new Dir('saves'));
  ApplicationProfile.directoryHandle = root as any;
  GameFileSystem.invalidateDirectoryCaches();
});

test('a new save goes into the folder that is there, whatever its casing', async () => {
  expect(await GameFileSystem.mkdir('Saves/000002 - Game1')).toBe(true);
  expect([...root.dirs.keys()]).toEqual(['saves']);
  expect([...root.dirs.get('saves')!.dirs.keys()]).toEqual(['000002 - Game1']);
});

test('no second folder is made next to one with other casing', async () => {
  expect(await GameFileSystem.mkdir('Saves')).toBe(true);
  expect([...root.dirs.keys()]).toEqual(['saves']);
});

test('a missing parent is only made when asked for', async () => {
  expect(await GameFileSystem.mkdir('Override/new')).toBe(false);
  expect(await GameFileSystem.mkdir('Override/new', { recursive: true })).toBe(true);
  expect([...root.dirs.get('Override')!.dirs.keys()]).toEqual(['new']);
});
