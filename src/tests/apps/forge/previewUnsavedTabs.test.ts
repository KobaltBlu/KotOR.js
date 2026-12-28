import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const text = (value: string) => new TextEncoder().encode(value);
const files = new Map<string, Uint8Array>();
const writes: string[] = [];
const forgeState: any = { nwScriptParser: { errors: [], parseScript(code: string){ this.program = code; } } };

jest.mock('@apps/forge/KotOR', () => ({}));
jest.mock('@apps/forge/states/ForgeState', () => ({ ForgeState: forgeState }));
jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: {
    hasRoot: () => true,
    readdir: async () => [...files.keys()],
    readFile: async (path: string) => files.get(path),
    writeFile: async (path: string) => { writes.push(path); return true; },
    mkdir: async () => true,
  },
}));
jest.mock('@core/nwscript/compiler/NWScriptCompiler', () => ({
  NWScriptCompiler: class {
    errors: any[] = [];
    constructor(private program: string){}
    compile(){ return new TextEncoder().encode(`ncs:${this.program.trim()}`); }
  },
}));

import { compileAllNssBeforeModulePack, NssIncludeCache, resolveIncludesForNss } from '@apps/forge/helpers/ForgeNWScriptCompile';
import { buildProjectModuleErf } from '@apps/forge/helpers/exportProjectModule';

function tab(path: string, contents: string, where: any = { useProjectFileSystem: true }){
  const ext = path.split('.').pop()!;
  return {
    type: 'TabTextEditorState',
    save: jest.fn(),
    file: { unsaved_changes: true, path, ext, resref: path.split('/').pop()!.split('.')[0], ...where },
    getUnsavedFiles: async () => ({ [ext]: text(contents) }),
    code: contents,
  };
}

const decode = (data?: Uint8Array) => new TextDecoder().decode(data);

beforeEach(() => {
  files.clear();
  writes.length = 0;
  files.set('scripts\\k_door.nss', text('void main(){ saved; }'));
  files.set('tables\\spells.2da', text('saved table'));
});

describe('compiling every script', () => {
  beforeEach(() => { files.clear(); forgeState.tabManager = { tabs: [] }; });

  test('leaves out scripts that are only included, and reads each include once', async () => {
    const { ProjectFileSystem } = jest.requireMock('@apps/forge/ProjectFileSystem') as any;
    const read = jest.spyOn(ProjectFileSystem, 'readFile');
    files.set('k_inc.nss', text('int A;'));
    files.set('one.nss', text('#include "k_inc"\nvoid main(){}'));
    files.set('two.nss', text('#include "k_inc"\nvoid main(){}'));
    const { outcome } = await compileAllNssBeforeModulePack();
    expect(outcome).toMatchObject({ total: 2, succeeded: 2, failed: 0, includeOnly: ['k_inc.nss'] });
    // Once as a script of its own, once as an include.
    expect(read.mock.calls.filter(([path]) => path === 'k_inc.nss')).toHaveLength(2);
  });

  test('an include that is no longer in the script is not compiled in', async () => {
    files.set('k_inc.nss', text('int A;'));
    const includes = new NssIncludeCache();
    expect([...(await resolveIncludesForNss('#include "k_inc"', includes)).keys()]).toEqual(['k_inc']);
    expect([...(await resolveIncludesForNss('void main(){}', includes)).keys()]).toEqual([]);
  });

  test('an include open in a tab is taken as it is there', async () => {
    files.set('k_inc.nss', text('int A;'));
    const includes = new NssIncludeCache();
    await resolveIncludesForNss('#include "k_inc"', includes);
    forgeState.tabManager = { tabs: [tab('k_inc.nss', 'int B;')] };
    expect((await resolveIncludesForNss('#include "k_inc"', includes)).get('k_inc')).toBe('int B;');
  });
});

describe('building a module with unsaved tabs open', () => {
  test('uses what the tabs hold and writes nothing', async () => {
    const tabs = [tab('scripts/k_door.nss', 'void main(){ edited; }'), tab('tables/spells.2da', 'edited table')];
    forgeState.tabManager = { tabs };
    const { ok, overrides } = await compileAllNssBeforeModulePack();
    expect(ok).toBe(true);
    expect(writes).toEqual([]);
    for (const open of tabs) {
      expect(open.save).not.toHaveBeenCalled();
      expect(open.file.unsaved_changes).toBe(true);
    }
    expect(decode(overrides['tables/spells.2da'])).toBe('edited table');
    expect(decode(overrides['ncs/scripts/k_door.ncs'])).toBe('ncs:void main(){ edited; }');

    const built = await buildProjectModuleErf({
      files: [...files.keys()],
      readFile: async (path) => files.get(path),
      overrides,
    });
    expect(built.resourceCount).toBe(2);
    expect(built.skippedNss).toEqual([]);
  });

  test('a file edited in the game folder is used unless the project has its own', async () => {
    const inGame = { useGameFileSystem: true };
    forgeState.tabManager = {
      tabs: [tab('Override/spells.2da', 'game spells', inGame), tab('Override/feat.2da', 'game feats', inGame)],
    };
    const { overrides } = await compileAllNssBeforeModulePack();
    expect(decode(overrides['feat.2da'])).toBe('game feats');
    expect(overrides['spells.2da']).toBeUndefined();
  });
});
