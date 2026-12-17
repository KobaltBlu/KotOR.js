/**
 * @jest-environment node
 *
 * Read-only mode end to end through GameFileSystem: the install (a
 * webkitdirectory tree) is never written; saves, gameinprogress and screenshots
 * land in the writable layer (an in-memory stand-in for OPFS); anything else
 * is refused.
 */
import { beforeAll, beforeEach, describe, expect, test } from '@jest/globals';
import { MemoryDirectoryHandle } from '@apps/forge/virtual/MemoryDirectoryHandle';
import { buildWebKitGameDirectory, WebKitDirectoryHandle } from '@core/filesystem/adapters/WebKitDirectoryHandle';
import { isOverlayWritablePath, OverlayGameDirectoryHandle } from '@core/filesystem/adapters/OverlayGameDirectoryHandle';

class FakeFile {
  constructor(public webkitRelativePath: string, public bytes: Uint8Array) {}
  get name(){ return this.webkitRelativePath.split('/').pop() as string; }
  get size(){ return this.bytes.length; }
  slice(start: number, end: number){
    const part = this.bytes.slice(start, end);
    return { arrayBuffer: async () => part.buffer };
  }
  async arrayBuffer(){ return this.bytes.slice().buffer; }
}

const text = (s: string) => new TextEncoder().encode(s);
const str = (b: Uint8Array) => new TextDecoder().decode(b);

let GameFileSystem: typeof import('@core/filesystem/GameFileSystem').GameFileSystem;
let ApplicationProfile: typeof import('@core/utility/ApplicationProfile').ApplicationProfile;
let install: WebKitDirectoryHandle;
let storage: MemoryDirectoryHandle;
let overlay: OverlayGameDirectoryHandle;

beforeAll(async () => {
  (globalThis as any).FileSystemFileHandle = class {};
  ({ GameFileSystem } = await import('@core/filesystem/GameFileSystem'));
  ({ ApplicationProfile } = await import('@core/utility/ApplicationProfile'));
});

beforeEach(() => {
  install = buildWebKitGameDirectory([
    new FakeFile('swkotor/chitin.key', text('KEY V1  0123456789')),
    new FakeFile('swkotor/Override/custom.utc', text('original utc')),
    new FakeFile('swkotor/saves/000001 - Retail/SAVEGAME.sav', text('retail save')),
    new FakeFile('swkotor/saves/000001 - Retail/savenfo.res', text('retail nfo')),
    new FakeFile('swkotor/gameinprogress/stale.res', text('stale')),
  ] as any)!;
  storage = new MemoryDirectoryHandle('kotor');
  overlay = OverlayGameDirectoryHandle.create(install as any, storage as any);
  (ApplicationProfile as any).ENV = 'BROWSER';
  (ApplicationProfile as any).profile = {};
  GameFileSystem.bindRootDirectory(overlay as any);
});

async function storageHas(path: string): Promise<boolean> {
  const parts = path.split('/');
  const file = parts.pop() as string;
  let dir: any = storage;
  try{
    for(const part of parts) dir = await dir.getDirectoryHandle(part);
    await dir.getFileHandle(file);
    return true;
  }catch{
    return false;
  }
}

describe('write allowlist', () => {
  test.each([
    [['gameinprogress', 'x.res'], 'file', true],
    [['Saves', '000002 - Quick', 'SAVEGAME.sav'], 'file', true],
    [['saves'], 'directory', true],
    [['KotOR0001.tga'], 'file', true],
    [['K2_00001.tga'], 'file', true],
    [['override', 'x.utc'], 'file', false],
    [['chitin.key'], 'file', false],
    [['data'], 'directory', false],
    [['override', 'KotOR0001.tga'], 'file', false],
  ])('%j (%s) -> %s', (segments, kind, expected) => {
    expect(isOverlayWritablePath(segments as string[], kind as any)).toBe(expected);
  });
});

describe('read-only overlay through GameFileSystem', () => {
  test('reads install files, sparse and whole', async () => {
    expect(str(await GameFileSystem.readFile('chitin.key'))).toBe('KEY V1  0123456789');
    const handle = await GameFileSystem.open('CHITIN.KEY');
    const out = new Uint8Array(4);
    await GameFileSystem.read(handle, out, 0, 4, 8);
    expect(str(out)).toBe('0123');
  });

  test('writes gameinprogress to storage, never to the install', async () => {
    await GameFileSystem.mkdir('gameinprogress');
    expect(await GameFileSystem.writeFile('gameinprogress/inventory.res', text('inv'))).toBe(true);
    expect(await storageHas('gameinprogress/inventory.res')).toBe(true);
    expect(str(await GameFileSystem.readFile('gameinprogress/inventory.res'))).toBe('inv');
  });

  test("hides the install's own gameinprogress", async () => {
    expect(await GameFileSystem.exists('gameinprogress/stale.res')).toBe(false);
    expect(await GameFileSystem.exists('gameinprogress')).toBe(false);
  });

  test('refuses writes outside the allowlist and leaves the install untouched', async () => {
    expect(await GameFileSystem.writeFile('override/custom.utc', text('changed'))).toBe(false);
    expect(await GameFileSystem.writeFile('override/new.utc', text('new'))).toBe(false);
    expect(await GameFileSystem.writeFile('dialog.tlk', text('x'))).toBe(false);
    expect(str(await GameFileSystem.readFile('override/custom.utc'))).toBe('original utc');
    expect(await storageHas('override/custom.utc')).toBe(false);
    expect(await GameFileSystem.mkdir('modules2')).toBe(false);
  });

  test('screenshots at the root go to storage and show in the root listing', async () => {
    expect(await GameFileSystem.writeFile('KotOR0000.tga', text('tga'))).toBe(true);
    expect(await storageHas('KotOR0000.tga')).toBe(true);
    const root = await GameFileSystem.readdir('');
    expect(root).toEqual(expect.arrayContaining(['chitin.key', 'KotOR0000.tga']));
  });

  test('new saves land in storage and list alongside install saves', async () => {
    await GameFileSystem.mkdir('Saves');
    await GameFileSystem.mkdir('Saves/000002 - Game1');
    expect(await GameFileSystem.writeFile('Saves/000002 - Game1/SAVEGAME.sav', text('mine'))).toBe(true);
    expect(await storageHas('Saves/000002 - Game1/SAVEGAME.sav')).toBe(true);
    const slots = await GameFileSystem.readdir('Saves', { list_dirs: true } as any);
    expect(slots.map((s) => s.replace(/\\/g, '/').toLowerCase()).sort()).toEqual(['saves/000001 - retail', 'saves/000002 - game1']);
    expect(str(await GameFileSystem.readFile('Saves/000001 - Retail/SAVEGAME.sav'))).toBe('retail save');
  });

  test('deleting a save made here works; an install save stays', async () => {
    await GameFileSystem.mkdir('Saves');
    await GameFileSystem.mkdir('Saves/000002 - Game1');
    await GameFileSystem.writeFile('Saves/000002 - Game1/SAVEGAME.sav', text('mine'));
    expect(await GameFileSystem.rmdir('Saves/000002 - Game1', { recursive: true })).toBe(true);
    expect(await GameFileSystem.exists('Saves/000002 - Game1')).toBe(false);

    await GameFileSystem.rmdir('Saves/000001 - Retail', { recursive: true });
    expect(await GameFileSystem.exists('Saves/000001 - Retail/SAVEGAME.sav')).toBe(true);
  });

  test('saving over an install save writes a copy in storage that shadows it', async () => {
    expect(await GameFileSystem.writeFile('Saves/000001 - Retail/SAVEGAME.sav', text('overwritten'))).toBe(true);
    expect(str(await GameFileSystem.readFile('Saves/000001 - Retail/SAVEGAME.sav'))).toBe('overwritten');
    expect(str(await GameFileSystem.readFile('Saves/000001 - Retail/savenfo.res'))).toBe('retail nfo');
    const install = await (await (await (overlay.installHandle as any).getDirectoryHandle('saves')).getDirectoryHandle('000001 - Retail')).getFileHandle('SAVEGAME.sav');
    expect(str(new Uint8Array(await (await install.getFile()).arrayBuffer()))).toBe('retail save');
  });

  test('unlink removes storage files but not install files', async () => {
    await GameFileSystem.mkdir('gameinprogress');
    await GameFileSystem.writeFile('gameinprogress/a.res', text('a'));
    await GameFileSystem.unlink('gameinprogress/a.res');
    expect(await GameFileSystem.exists('gameinprogress/a.res')).toBe(false);
    await expect(GameFileSystem.unlink('override/custom.utc')).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(await GameFileSystem.exists('override/custom.utc')).toBe(true);
  });

  test('a fresh overlay over the same storage sees earlier saves (next session)', async () => {
    await GameFileSystem.mkdir('Saves');
    await GameFileSystem.mkdir('Saves/000003 - Later');
    await GameFileSystem.writeFile('Saves/000003 - Later/SAVEGAME.sav', text('kept'));
    GameFileSystem.bindRootDirectory(OverlayGameDirectoryHandle.create(install as any, storage as any) as any);
    expect(str(await GameFileSystem.readFile('Saves/000003 - Later/SAVEGAME.sav'))).toBe('kept');
  });

  test('tells install paths apart from paths made here', async () => {
    await GameFileSystem.mkdir('Saves');
    await GameFileSystem.mkdir('Saves/000002 - Game1');
    await GameFileSystem.writeFile('Saves/000002 - Game1/SAVEGAME.sav', text('mine'));
    expect(await GameFileSystem.isInReadOnlyInstall('Saves/000001 - Retail')).toBe(true);
    expect(await GameFileSystem.isInReadOnlyInstall('saves/000001 - retail/savegame.sav')).toBe(true);
    expect(await GameFileSystem.isInReadOnlyInstall('Saves/000002 - Game1')).toBe(false);
    expect(await GameFileSystem.isInReadOnlyInstall('gameinprogress/stale.res')).toBe(false);
  });

  test('asks the install for read permission only', async () => {
    expect(await GameFileSystem.validateDirectoryHandle(overlay as any)).toBe(true);
  });
});
