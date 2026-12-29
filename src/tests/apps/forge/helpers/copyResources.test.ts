/**
 * Copying game files into the project and Override: names, companions,
 * overwriting and what is reported.
 */
import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const project = new Map<string, Uint8Array>();
const game = new Map<string, Uint8Array>();
const source = new Map<string, Uint8Array>();
const registered: unknown[][] = [];
let hasProject = true;

jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: {
    hasRoot: () => hasProject,
    mkdir: async () => true,
    writeFile: async (path: string, data: Uint8Array) => { project.set(path, data); return true; },
  },
}));
jest.mock('@apps/forge/KotOR', () => ({
  ResourceTypes: { utc: 2027, mdl: 2002, mdx: 3008 },
  ResourceLoader: { registerOverrideFile: (...args: unknown[]) => registered.push(args) },
  GameFileSystem: {
    exists: async () => true,
    mkdir: async () => true,
    readdir: async () => [...game.keys()],
    writeFile: async (path: string, data: Uint8Array) => { game.set(path, data); return true; },
  },
}));
jest.mock('@apps/forge/EditorFile', () => ({ EditorFile: class EditorFile {} }));
jest.mock('@apps/forge/FileTypeManager', () => ({ FileTypeManager: {} }));
jest.mock('@apps/forge/helpers/AssetExtraction', () => ({
  ArchiveReadCache: class {
    async read(path: string){ return source.get(path) ?? new Uint8Array(0); }
    async dispose(){}
  },
  createProgressModal: () => ({ setProgress(){}, close(){} }),
  createThrottledProgress: () => Object.assign(() => {}, { flush(){} }),
}));
jest.mock('@apps/forge/module-editor/blueprints/blueprintClone', () => ({
  DEFAULT_BLUEPRINT_DIR: 'blueprints',
  isBlueprintExt: (ext: string) => ext === 'utc',
  projectFileIndex: async () => new Map([...project.keys()].map((path) => [path.split('/').pop()!.toLowerCase(), path])),
}));

import { copyResources, withCompanions } from '@apps/forge/helpers/copyResources';
import { ForgeMessages } from '@apps/forge/messages/ForgeMessages';

const bytes = (n: number) => new Uint8Array([n]);
const notices = () => ForgeMessages.getNotices().map((notice) => `${notice.kind}: ${notice.text}`);
/** Answer the next question with one of its choices. */
const answerWith = (choice: string) => {
  const stop = ForgeMessages.subscribe(() => {
    const question = ForgeMessages.getQuestion();
    if (question) { stop(); question.answer(choice); }
  });
};

ForgeMessages.attachHost();
beforeEach(() => {
  [project, game, source].forEach((files) => files.clear());
  registered.length = 0;
  hasProject = true;
  [...ForgeMessages.getNotices()].forEach((notice) => ForgeMessages.dismiss(notice.id));
});

describe('withCompanions', () => {
  test('a model brings its MDX, from an archive or a folder', () => {
    expect(withCompanions([{ name: 'a.mdl', path: 'bif://game.dir/data/models.bif?resref=a&restype=mdl' }])[1])
      .toEqual({ name: 'a.mdx', path: 'bif://game.dir/data/models.bif?resref=a&restype=mdx', optional: true });
    expect(withCompanions([{ name: 'a.mdl', path: 'file://game.dir/Override/a.mdl' }])[1].path)
      .toBe('file://game.dir/Override/a.mdx');
  });

  test('a file listed twice is copied once', () => {
    const files = [{ name: 'a.mdl', path: 'x?restype=mdl' }, { name: 'a.mdx', path: 'x?restype=mdx' }, { name: 'A.MDL', path: 'y?restype=mdl' }];
    expect(withCompanions(files)).toHaveLength(2);
    expect(withCompanions(files).some((file) => file.optional)).toBe(false);
  });
});

describe('copyResources', () => {
  test('blueprints go with the project\'s blueprints, other files at its top', async () => {
    source.set('1', bytes(1)).set('2', bytes(2));
    expect(await copyResources([{ name: 'c.utc', path: '1' }, { name: 'd.2da', path: '2' }], 'project'))
      .toEqual(['blueprints/c.utc', 'd.2da']);
  });

  test('an existing copy is replaced where it is, only after asking', async () => {
    project.set('people/c.utc', bytes(9));
    source.set('1', bytes(1));
    answerWith('cancel');
    expect(await copyResources([{ name: 'C.utc', path: '1' }], 'project')).toEqual([]);
    expect(project.get('people/c.utc')).toEqual(bytes(9));
    answerWith('ok');
    expect(await copyResources([{ name: 'C.utc', path: '1' }], 'project')).toEqual(['people/c.utc']);
    expect([...project.keys()]).toEqual(['people/c.utc']);
  });

  test('the files already there can be kept while the rest is copied', async () => {
    project.set('a.2da', bytes(9));
    source.set('1', bytes(1)).set('2', bytes(2));
    answerWith('save');
    await copyResources([{ name: 'a.2da', path: '1' }, { name: 'b.2da', path: '2' }], 'project');
    expect(project.get('a.2da')).toEqual(bytes(9));
    expect(project.get('b.2da')).toEqual(bytes(2));
  });

  test('a file in Override is found by the game at once', async () => {
    source.set('1', bytes(1));
    await copyResources([{ name: 'C.utc', path: '1' }], 'override');
    expect([...game.keys()]).toEqual(['Override/C.utc']);
    expect(registered).toEqual([[2027, 'c', 'Override/C.utc']]);
  });

  test('a missing companion is not reported, a file that can\'t be read is', async () => {
    source.set('m?restype=mdl', bytes(1));
    await copyResources(withCompanions([{ name: 'm.mdl', path: 'm?restype=mdl' }]), 'project');
    expect(notices()).toEqual(['success: Copied m.mdl to the project (m.mdl).']);
    await copyResources([{ name: 'gone.2da', path: 'nowhere' }], 'project');
    expect(notices()).toContain('error: gone.2da could not be copied to the project.');
  });

  test('without a project nothing is written and the reason is given', async () => {
    hasProject = false;
    source.set('1', bytes(1));
    expect(await copyResources([{ name: 'a.2da', path: '1' }], 'project')).toEqual([]);
    expect(notices()).toEqual(['error: Open a project first: the files are copied into it.']);
  });
});
