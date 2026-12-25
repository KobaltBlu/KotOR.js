import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const types: Record<string, number> = { '2da': 2017, utp: 2044, bif: 1, mdl: 2002, mdx: 3008 };
const env = { ENV: 0 };
const writes: string[] = [];
const recent: any[] = [];

jest.mock('@/KotOR', () => ({
  ResourceTypes: new Proxy({} as any, {
    get: (_t, key: string) => (key === 'getKeyByValue'
      ? (value: number) => Object.keys(types).find((k) => types[k] === value)
      : types[key]),
  }),
  ApplicationProfile: env,
  ApplicationEnvironment: { ELECTRON: 1, BROWSER: 0 },
  GameFileSystem: { writeFile: async (p: string) => { writes.push(`game:${p}`); return true; } },
}));
jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: {
    hasRoot: () => true,
    writeFile: async (p: string) => { writes.push(`project:${p}`); return true; },
    readFile: async () => new Uint8Array([9]),
  },
}));
jest.mock('@apps/forge/states/ForgeState', () => ({
  ForgeState: { addRecentFile: (file: any) => { recent.push(file); } },
}));

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { EditorFile } from '@apps/forge/EditorFile';

const bytes = (...values: number[]) => new Uint8Array(values);

function handle(name: string, contents: Uint8Array, permission = 'granted'): any {
  return {
    name,
    queryPermission: async () => permission,
    requestPermission: async () => permission,
    getFile: async () => ({ arrayBuffer: async () => contents.buffer }),
    createWritable: async () => ({
      write: async () => { writes.push(`handle:${name}`); },
      close: async () => undefined,
    }),
  };
}

beforeEach(() => { writes.length = 0; recent.length = 0; env.ENV = 0; });

describe('a file saved under a new name', () => {
  test.each([
    ['the project', 'file://project.dir/spells.2da'],
    ['the game folder', 'file://game.dir/Override/spells.2da'],
    ['a game archive', 'bif://game.dir/data/2da.bif?resref=spells&restype=2da'],
  ])('from %s saves to the new place from then on', async (_where, uri) => {
    const file = EditorFile.fromReference(uri);
    file.retarget({
      path: EditorFile.referenceURIForSystemVirtualName('mine.2da'),
      handle: handle('mine.2da', bytes()),
      buffer: bytes(1),
    });
    expect(file.archive_path).toBeUndefined();
    expect(file.getPrettyPath()).toBe('');
    expect(file.path).toBe('mine.2da');
    expect(await file.writeBuffer(bytes(2))).toBe(true);
    expect(writes).toEqual(['handle:mine.2da']);
  });

  test('takes its type from the new name', () => {
    const file = EditorFile.fromReference('file://project.dir/spells.2da');
    file.retarget({ path: 'file://system.dir/spells.csv', buffer: bytes(1) });
    expect(file.getFilename()).toBe('spells.csv');
  });
});

describe('what a path says about where the file is', () => {
  test('a full path replaces the old folder, a relative one keeps it', () => {
    const file = new EditorFile({ path: 'a.2da', useProjectFileSystem: true });
    expect(file.useProjectFileSystem).toBe(true);
    file.setPath('file://game.dir/a.2da');
    expect([file.useProjectFileSystem, file.useGameFileSystem]).toEqual([false, true]);
    file.setPath('C:\\mods\\a.2da');
    expect([file.useProjectFileSystem, file.useGameFileSystem]).toEqual([false, false]);
  });
});

describe('remembering files between sessions', () => {
  test('a recent file is read again from disk', async () => {
    const opened = new EditorFile({
      path: 'file://system.dir/a.2da', handle: handle('a.2da', bytes(7, 7)), buffer: bytes(1),
    });
    const entry = opened.toRecentEntry();
    expect(entry.buffer.length).toBe(0);
    expect(entry.toReferenceURI()).toBe(opened.toReferenceURI());
    expect(Array.from((await entry.readFile()).buffer)).toEqual([7, 7]);
  });

  test('bytes that exist nowhere else are kept', () => {
    const dropped = new EditorFile({ path: 'file://system.dir/a.2da', buffer: bytes(1) });
    expect(Array.from(dropped.toRecentEntry().buffer)).toEqual([1]);
  });

  test('a recent entry does not share edits with the open file', () => {
    const file = EditorFile.fromReference('file://project.dir/a.2da');
    const entry = file.toRecentEntry();
    file.buffer = bytes(5);
    file.unsaved_changes = true;
    expect(entry).not.toBe(file);
    expect(entry.unsaved_changes).toBe(false);
  });

  test('unsaved edits of an open tab come back as unsaved', async () => {
    const file = EditorFile.fromReference('file://project.dir/a.2da');
    await file.readFile();
    file.unsaved_changes = true;
    expect(file.toStored({ keepEdits: true }).buffer).toBeUndefined();
    file.buffer = bytes(4);
    const back = EditorFile.revive({ ...file.toStored({ keepEdits: true }) });
    expect(Array.from(back.buffer)).toEqual([4]);
    expect(back.unsaved_changes).toBe(true);
  });

  test('a file that may not be read is an error, not an empty file', async () => {
    const file = new EditorFile({ path: 'file://system.dir/a.2da', handle: handle('a.2da', bytes(1), 'denied') });
    await expect(file.readFile()).rejects.toThrow('Permission');
    await expect(new EditorFile({ path: 'file://system.dir/b.2da' }).readFile()).rejects.toThrow('b.2da');
  });

  test('knows its folder in a browser that leaves the host out of file: addresses', async () => {
    const RealURL = globalThis.URL;
    globalThis.URL = class extends RealURL {
      get hostname(){ return this.protocol === 'file:' ? '' : super.hostname; }
    } as typeof URL;
    try{
      const file = new EditorFile({ path: 'file://project.dir/module.ifo', useProjectFileSystem: true });
      expect(file.useProjectFileSystem).toBe(true);
      expect(file.path).toBe('module.ifo');
      expect(Array.from((await file.readFile()).buffer)).toEqual([9]);
      expect(EditorFile.revive({ path: 'file://game.dir/Override/a.2da' }).useGameFileSystem).toBe(true);
    }finally{
      globalThis.URL = RealURL;
    }
  });
});

describe('reading a model', () => {
  test('hands back the bytes it was opened with', async () => {
    const file = new EditorFile({ resref: 'a', reskey: 2002, buffer: bytes(1), buffer2: bytes(2) });
    expect(await file.readFile()).toEqual({ buffer: bytes(1), buffer2: bytes(2) });
  });

  test('does without a missing MDX', async () => {
    const file = new EditorFile({ resref: 'a', reskey: 2002, buffer: bytes(1) });
    expect(await file.readFile()).toEqual({ buffer: bytes(1), buffer2: bytes() });
  });

  test('says so when it cannot be read', async () => {
    const options = { path: 'file://system.dir/a.mdl' };
    await expect(new EditorFile(options).readFile()).rejects.toThrow('a.mdl');
    await expect(new EditorFile({ ...options, handle: handle('a.mdl', bytes(1), 'denied') }).readFile()).rejects.toThrow('Permission');
    env.ENV = 1;
    await expect(new EditorFile({ path: 'file://system.dir/no/such/a.mdl' }).readFile()).rejects.toThrow();
  });
});

test('a model opened from disk has its .mdx as a disk path, and no bytes yet', () => {
  const pair = new EditorFile({ path: 'file:///C:/mods/a.mdl', path2: 'file:///C:/mods/a.mdx' } as any);
  expect([pair.path, pair.path2]).toEqual(['C:/mods/a.mdl', 'C:/mods/a.mdx']);
  expect(new EditorFile({ path: 'file:///home/a.mdl', path2: 'file:///home/a.mdx' } as any).path2).toBe('/home/a.mdx');
  expect(new EditorFile({ path: 'C:/mods/a.mdl' } as any).buffer2).toEqual(new Uint8Array(0));
});

test('a model remembered by its .mdl alone reads the .mdx beside it on the desktop', async () => {
  env.ENV = 1;
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'forge-mdx-'));
  try {
    fs.writeFileSync(path.join(folder, 'a.mdl'), bytes(1));
    const reopen = () => EditorFile.fromReference(`file:///${folder.replace(/\\/g, '/').replace(/^\//, '')}/a.mdl`);
    expect((await reopen().readFile()).buffer2).toEqual(bytes());
    fs.writeFileSync(path.join(folder, 'a.mdx'), bytes(2, 3));
    expect((await reopen().readFile()).buffer2).toEqual(bytes(2, 3));
  } finally {
    fs.rmSync(folder, { recursive: true });
  }
});
