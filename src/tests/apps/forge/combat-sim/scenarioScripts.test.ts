import { beforeEach, describe, expect, jest, test } from '@jest/globals';

const text = (value: string) => new TextEncoder().encode(value);
const files = new Map<string, Uint8Array>();
const forgeState: any = {
  tabManager: { tabs: [] },
  nwScriptParser: {
    errors: [], program: "",
    parseScript(code: string){
      this.errors = code.includes('bad') ? [{ message: 'bad word @ 0:0' }] : [];
      this.program = code;
    },
  },
};
const compiles = jest.fn();

jest.mock('@apps/forge/KotOR', () => ({
  ResourceTypes: { nss: 2009, ncs: 2010 },
  GameFileSystem: { exists: async () => false },
  ResourceLoader: {
    loadResource: async (_type: number, name: string) => (name === 'k_stock' ? new TextEncoder().encode('int STOCK;') : undefined),
    hasOverrideFile: (_type: number, name: string) => name === 'k_door',
  },
}));
jest.mock('@apps/forge/states/ForgeState', () => ({ ForgeState: forgeState }));
jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: {
    hasRoot: () => true,
    readdir: async () => [...files.keys()],
    readFile: async (path: string) => {
      const data = files.get(path) ?? files.get(path.replace(/\//g, '\\'));
      if (!data) throw new Error(`no ${path}`);
      return data;
    },
    exists: async (path: string) => files.has(path.replace(/\//g, '\\')),
    mkdir: async () => true,
    writeFile: async (path: string, data: Uint8Array) => { files.set(path.replace(/\//g, '\\'), data); return true; },
  },
}));
jest.mock('@core/nwscript/compiler/NWScriptCompiler', () => ({
  NWScriptCompiler: class {
    errors: any[] = [];
    sites: any = { functions: [], calls: [] };
    constructor(private program: string){}
    compile(){ compiles(); return new TextEncoder().encode(this.program); }
  },
}));

import { ScenarioScripts } from '@apps/forge/combat-sim/ScenarioScripts';

const decode = (data?: Uint8Array) => new TextDecoder().decode(data);

beforeEach(() => {
  files.clear();
  compiles.mockClear();
  forgeState.tabManager.tabs = [];
  files.set('k1\\include\\mp_inc.nss', text('int SHARED;'));
  files.set('k1\\boss\\k_hb.nss', text('#include "mp_inc"\n#include "k_stock"\nvoid main(){}'));
  files.set('k1\\boss\\k_door.nss', text('void main(){ door; }'));
  files.set('tsl\\boss\\k_hb.nss', text('void main(){ tsl; }'));
  files.set('tsl\\include\\mp_inc.nss', text('int TSL;'));
});

const fight = () => new ScenarioScripts(['k1/include', 'k1/boss']);

describe('the scripts of a scenario', () => {
  test('come from its own folders and the game, not from others of the project', async () => {
    const { scripts, problems } = await fight().compile();
    expect(problems).toEqual([]);
    expect([...scripts.keys()].sort()).toEqual(['k_door', 'k_hb']);
    const code = decode(scripts.get('k_hb'));
    expect(code).toContain('int SHARED;');
    expect(code).toContain('int STOCK;');
    expect(code).not.toContain('TSL');
  });

  test('are compiled again only when they or their includes changed', async () => {
    const scripts = fight();
    await scripts.compile();
    expect(compiles).toHaveBeenCalledTimes(2);

    files.set('k1\\include\\mp_inc.nss', text('int SHARED_2;'));
    const second = await scripts.compile();
    expect([...second.changed.keys()]).toEqual(['k_hb']);
    expect(second.scripts.size).toBe(2);
    expect(compiles).toHaveBeenCalledTimes(3);

    expect((await scripts.compile()).changed.size).toBe(0);
  });

  test('stay as they were when one does not compile, and are all taken once it does', async () => {
    const scripts = fight();
    await scripts.compile();
    files.set('k1\\boss\\k_door.nss', text('void main(){ door2; }'));
    files.set('k1\\boss\\k_hb.nss', text('void main(){ bad; }'));
    const broken = await scripts.compile();
    expect(broken.changed.size).toBe(0);
    expect(decode(broken.scripts.get('k_door'))).not.toContain('door2');
    expect(broken.problems.join()).toContain('k1/boss/k_hb.nss');

    files.set('k1\\boss\\k_hb.nss', text('void main(){ good; }'));
    expect([...(await scripts.compile()).changed.keys()].sort()).toEqual(['k_door', 'k_hb']);
  });

  test('are read as saved, whatever an open editor holds', async () => {
    forgeState.tabManager.tabs = [{ file: { ext: 'nss', resref: 'mp_inc' }, code: 'int UNSAVED;' }];
    expect(decode((await fight().compile()).scripts.get('k_hb'))).not.toContain('UNSAVED');
  });

  test('are compiled with the values changed here, and the files keep theirs', async () => {
    files.set('k1\\include\\mp_inc.nss', text('float REACH = 4.0;'));
    const scripts = fight();
    await scripts.compile();
    const [{ constants: [reach] }] = scripts.drafts.constants();
    scripts.drafts.set('mp_inc', reach.token, '5.5');
    const { changed } = await scripts.compile();
    expect([...changed.keys()]).toEqual(['k_hb']);
    expect(decode(changed.get('k_hb'))).toContain('float REACH = 5.5;');
    expect(decode(files.get('k1\\include\\mp_inc.nss'))).toBe('float REACH = 4.0;');

    files.set('k1\\include\\mp_inc.nss', text('float REACH = 9.0;'));
    const { lost, scripts: now } = await scripts.compile();
    expect(lost).toMatchObject([{ file: 'mp_inc', name: 'REACH', to: '5.5' }]);
    expect(decode(now.get('k_hb'))).toContain('float REACH = 9.0;');
  });

  test('in a later folder win, source or compiled', async () => {
    files.set('extra\\k_door.ncs', text('ready made'));
    const { scripts } = await new ScenarioScripts(['k1/include', 'k1/boss', 'extra']).compile();
    expect(decode(scripts.get('k_door'))).toBe('ready made');
    expect(scripts.size).toBe(2);
  });

  test('are told of only for files in the folders themselves', () => {
    const scripts = fight();
    expect(scripts.covers('K1\\boss\\K_HB.nss')).toBe(true);
    expect(scripts.covers('k1/boss/notes.txt')).toBe(false);
    expect(scripts.covers('k1/boss/old/k_hb.nss')).toBe(false);
    expect(scripts.covers('tsl/boss/k_hb.nss')).toBe(false);
    const own = new ScenarioScripts(['.']);
    expect([own.covers('my_power.nss'), own.covers('k1/boss/k_hb.nss')]).toEqual([true, false]);
  });

  test('an empty or misspelt folder is a problem, and Override files that hide them are named', async () => {
    expect((await new ScenarioScripts(['k1/bos']).compile()).problems).toEqual(['There are no scripts in "k1/bos".']);
    const scripts = fight();
    await scripts.compile();
    expect(scripts.hiddenByOverride()).toEqual(['k_door']);
  });
});

describe('changing the scripts', () => {
  test('keeps a file’s every other byte, and leaves it alone when the change would not compile', async () => {
    const before = Uint8Array.from([...text('// caf'), 0xe9, ...text('\r\nvoid main(){ door; }\r\n')]);
    files.set('k1\\boss\\k_door.nss', before);
    const scripts = fight();
    await scripts.compile();
    await expect(scripts.change('k_door', (source) => source.replace('door', 'bad'))).rejects.toThrow('as it was');
    expect(files.get('k1\\boss\\k_door.nss')).toBe(before);

    const { after } = await scripts.change('k_door', (source) => source.replace('door', 'open'));
    expect([...after]).toEqual([...text('// caf'), 0xe9, ...text('\r\nvoid main(){ open; }\r\n')]);
    expect(files.get('k1\\boss\\k_door.nss')).toEqual(after);
    expect(scripts.drafts.saved('k_door')).toContain('open');
  });

  test('is refused when the file was saved elsewhere since it was read', async () => {
    const scripts = fight();
    await scripts.compile();
    files.set('k1\\boss\\k_door.nss', text('void main(){ newer; }'));
    await expect(scripts.change('k_door', (source) => source)).rejects.toThrow('changed just now');
  });

  test('new ones go in the last folder, spelt as it is, and never over another', async () => {
    const scripts = new ScenarioScripts(['k1/include', 'k1/Boss']);
    expect(await scripts.create('my_move', 'void main()\n{\n}\n')).toBe('k1/Boss/my_move.nss');
    expect(decode(files.get('k1\\Boss\\my_move.nss'))).toBe('void main()\r\n{\r\n}\r\n');
    expect(scripts.drafts.saved('my_move')).toBeDefined();
    await expect(scripts.create('my_move', '')).rejects.toThrow('already');
    await expect(new ScenarioScripts([]).create('x', '')).rejects.toThrow('no script folder');
  });
});
