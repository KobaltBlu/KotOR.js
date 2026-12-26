/**
 * Importing, duplicating, moving and deleting project files.
 */
import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const files = new Map<string, Uint8Array>();
const tabs: any[] = [];
const retargeted: string[][] = [];
let unreadable = '';

jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: {
    hasRoot: () => true,
    exists: async (rel: string) => [...files.keys()].some((path) => path === rel || path.startsWith(`${rel}/`)),
    mkdir: async () => true,
    readFile: async (rel: string) => {
      if (rel === unreadable) throw new Error('locked');
      return files.get(rel);
    },
    writeFile: async (rel: string, data: Uint8Array) => { files.set(rel, data); return true; },
    unlink: async (rel: string) => files.delete(rel),
    rmdir: async (rel: string) => {
      for (const path of [...files.keys()]) if (path.startsWith(`${rel}/`)) files.delete(path);
      return true;
    },
    rename: async (from: string, to: string) => {
      for (const [path, data] of [...files]) {
        if (path !== from && !path.startsWith(`${from}/`)) continue;
        files.delete(path);
        files.set(to + path.slice(from.length), data);
      }
      return true;
    },
    readdir: async (dir: string, opts: { recursive?: boolean; list_dirs?: boolean }) => {
      const inside = [...files.keys()].filter((path) => !dir || path.startsWith(`${dir}/`));
      const depth = dir ? dir.split('/').length : 0;
      if (opts.list_dirs) {
        return [...new Set(inside.filter((path) => path.split('/').length > depth + 1)
          .map((path) => path.split('/').slice(0, depth + 1).join('/')))];
      }
      return opts.recursive ? inside : inside.filter((path) => path.split('/').length === depth + 1);
    },
  },
}));
jest.mock('@apps/forge/EditorFile', () => ({ EditorFile: class EditorFile { constructor(public rel: string, public unsaved_changes = false){} } }));
jest.mock('@apps/forge/helpers/editorFileProjectPath', () => ({
  editorFileProjectRelativePath: (file: { rel: string }) => file.rel,
  remapProjectRelativeAfterRename: (jest.requireActual('@apps/forge/helpers/editorFileProjectPath') as any).remapProjectRelativeAfterRename,
}));
jest.mock('@apps/forge/helpers/retargetProjectTabs', () => ({
  retargetOpenProjectEditors: (from: string, to: string) => { retargeted.push([from, to]); },
}));
jest.mock('@apps/forge/states/ForgeState', () => ({ ForgeState: { tabManager: { tabs } } }));

const forgotten: string[][] = [];
const restored: Map<string, string>[] = [];
jest.mock('@apps/forge/module-editor/blueprints/blueprintClone', () => ({
  forgetBlueprintSources: async (paths: string[]) => { forgotten.push(paths); return new Map([['a.utc', 'b.utc']]); },
  restoreBlueprintSources: async (sources: Map<string, string>) => { restored.push(sources); },
}));

import { EditorFile } from '@apps/forge/EditorFile';
import { deleteProjectEntry, duplicateName, importFilesInto, moveProjectEntry, undoDelete } from '@apps/forge/helpers/projectFileActions';
import { ForgeMessages } from '@apps/forge/messages/ForgeMessages';

const bytes = (n: number) => new Uint8Array([n]);
const file = (name: string, n: number) => ({ name, arrayBuffer: async () => bytes(n).buffer }) as unknown as File;
const paths = () => [...files.keys()].sort();
const answerWith = (choice: string) => {
  const stop = ForgeMessages.subscribe(() => {
    const question = ForgeMessages.getQuestion();
    if (question) { stop(); question.answer(choice); }
  });
};

ForgeMessages.attachHost();
beforeEach(() => {
  files.clear();
  tabs.length = 0;
  retargeted.length = 0;
  unreadable = '';
  files.set('blueprints/guard.utc', bytes(1));
  files.set('blueprints/old/guard.utc', bytes(2));
  files.set('main.nss', bytes(3));
});

describe('duplicateName', () => {
  const free = (...taken: string[]) => (name: string) => taken.includes(name);
  test('counts up from a name that already has a number', () => {
    expect(duplicateName('guard.utc', free())).toBe('guard_2.utc');
    expect(duplicateName('guard_2.utc', free('guard_2.utc', 'guard_3.utc'))).toBe('guard_4.utc');
  });
  test('keeps a name the game can read', () => {
    expect(duplicateName('sixteen_letters_.utc', free())).toBe('sixteen_letter_2.utc');
  });
});

describe('importFilesInto', () => {
  test('writes the files into the folder', async () => {
    expect(await importFilesInto('scripts', [file('a.nss', 7)])).toEqual(['scripts/a.nss']);
    expect(files.get('scripts/a.nss')).toEqual(bytes(7));
  });
  test('keeps what is there and imports the rest when asked to', async () => {
    answerWith('save');
    expect(await importFilesInto('', [file('Main.nss', 9), file('new.nss', 8)])).toEqual(['new.nss']);
    expect(files.get('main.nss')).toEqual(bytes(3));
  });
  test('cancel writes nothing', async () => {
    answerWith('cancel');
    expect(await importFilesInto('', [file('main.nss', 9)])).toEqual([]);
    expect(files.get('main.nss')).toEqual(bytes(3));
  });
});

describe('moveProjectEntry', () => {
  test('moves the file and its open tab', async () => {
    expect(await moveProjectEntry('main.nss', 'blueprints')).toBe(true);
    expect(paths()).toContain('blueprints/main.nss');
    expect(retargeted).toEqual([['main.nss', 'blueprints/main.nss']]);
  });
  test('never replaces a file, nor moves a folder into itself', async () => {
    const before = paths();
    expect(await moveProjectEntry('blueprints/guard.utc', 'blueprints/old')).toBe(false);
    expect(await moveProjectEntry('blueprints', 'blueprints/old')).toBe(false);
    expect(await moveProjectEntry('main.nss', '')).toBe(false);
    expect(paths()).toEqual(before);
  });
});

describe('deleteProjectEntry', () => {
  test('closes the tabs on it, and Undo brings every file back', async () => {
    const remove = jest.fn(async () => true);
    tabs.push({ tabName: 'guard.utc', file: new (EditorFile as any)('blueprints/old/guard.utc'), remove });
    tabs.push({ tabName: 'main.nss', file: new (EditorFile as any)('main.nss'), remove: jest.fn() });
    const before = paths();
    answerWith('ok');
    expect(await deleteProjectEntry('blueprints', true)).toBe(true);
    expect(paths()).toEqual(['main.nss']);
    expect(remove).toHaveBeenCalledWith({ skipUnsavedConfirm: true });
    expect(tabs[1].remove).not.toHaveBeenCalled();
    expect(await undoDelete()).toBe(true);
    expect(paths()).toEqual(before);
    expect(files.get('blueprints/old/guard.utc')).toEqual(bytes(2));
  });
  test('a file that cannot be read for Undo is not deleted', async () => {
    unreadable = 'main.nss';
    answerWith('ok');
    expect(await deleteProjectEntry('main.nss', false)).toBe(false);
    expect(files.has('main.nss')).toBe(true);
  });
  test('Undo does not replace a new file with the same name', async () => {
    answerWith('ok');
    await deleteProjectEntry('main.nss', false);
    files.set('main.nss', bytes(5));
    expect(await undoDelete()).toBe(false);
    expect(files.get('main.nss')).toEqual(bytes(5));
  });
});
