/**
 * @jest-environment node
 *
 * Picking the game folder: the install itself works, the folder one level up
 * resolves to the install inside it, and every other pick gets a specific,
 * actionable reason instead of "chitin.key not found".
 */
import { describe, expect, test } from '@jest/globals';
import {
  checkGameFolder, describeGameFolderProblem, GameFolderProblem, problemForFolderName,
} from '@core/filesystem/gameFolderCheck';
import { buildWebKitDirectory } from '@core/filesystem/adapters/WebKitDirectoryHandle';
import { PathDirectory } from '@core/filesystem/adapters/PathDirectory';
import { mkdir, mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { buildKey, k1Markers, tslMarkers } from './keyFixture';

type Tree = { [name: string]: Tree | string | Uint8Array };
const isFile = (value: unknown): value is string | Uint8Array => typeof value === 'string' || value instanceof Uint8Array;

/** A directory handle over a plain object: strings and bytes are files, objects are folders. */
function dir(name: string, tree: Tree, opts: { throwOnList?: string } = {}): any {
  return {
    name,
    async *values(){
      if(opts.throwOnList) throw Object.assign(new Error('nope'), { name: opts.throwOnList });
      for(const [key, value] of Object.entries(tree)){
        yield { kind: isFile(value) ? 'file' : 'directory', name: key };
      }
    },
    async getDirectoryHandle(child: string){
      const value = tree[child];
      if(!value || isFile(value)) throw Object.assign(new Error('missing'), { name: 'NotFoundError' });
      return dir(child, value as Tree);
    },
    async getFileHandle(child: string){
      const value = tree[child];
      if(!isFile(value)) throw Object.assign(new Error('missing'), { name: 'NotFoundError' });
      return { getFile: async () => new Blob([value as BlobPart]) };
    },
  };
}

const install = (key: string | Uint8Array = 'k'): Tree => ({ 'chitin.key': key, 'dialog.tlk': 't', data: {}, modules: {}, override: {} });
const k1Install = () => install(buildKey(k1Markers));
const tslInstall = () => install(buildKey(tslMarkers));
const jadeInstall = () => install(buildKey([['appearance', 2017], ['global', 2017]]));

describe('checkGameFolder', () => {
  test('the install itself', async () => {
    const picked = dir('swkotor', install());
    const result = await checkGameFolder(picked);
    expect(result.root).toBe(picked);
  });

  test('chitin.key in any letter case', async () => {
    const result = await checkGameFolder(dir('swkotor', { 'CHITIN.KEY': 'k' }));
    expect(result.problem).toBeUndefined();
  });

  test('the folder one level up resolves to the install inside it', async () => {
    const result = await checkGameFolder(dir('common', { swkotor: install(), Steamworks: {} }));
    expect(result.root?.name).toBe('swkotor');
  });

  test('a folder holding both games asks which one', async () => {
    const result = await checkGameFolder(dir('common', { swkotor: install(), 'Knights of the Old Republic II': install() }));
    expect(result.problem).toEqual({ kind: 'several-installs', folder: 'common', installs: ['swkotor', 'Knights of the Old Republic II'] });
  });

  test('a folder inside the install', async () => {
    expect((await checkGameFolder(dir('Override', { 'k_hen.utc': 'x' }))).problem).toEqual({ kind: 'inside-install', folder: 'Override' });
    expect((await checkGameFolder(dir('data', { 'models.bif': 'x' }))).problem?.kind).toBe('inside-install');
  });

  test('an unrelated folder', async () => {
    expect((await checkGameFolder(dir('Downloads', { 'a.zip': 'x', stuff: {} }))).problem).toEqual({ kind: 'not-install', folder: 'Downloads' });
  });

  test('a folder that can no longer be read', async () => {
    expect((await checkGameFolder(dir('swkotor', {}, { throwOnList: 'NotFoundError' }))).problem).toEqual({ kind: 'unavailable', folder: 'swkotor' });
    expect((await checkGameFolder(dir('swkotor', {}, { throwOnList: 'NotAllowedError' }))).problem).toEqual({ kind: 'denied', folder: 'swkotor' });
  });
});

describe('checkGameFolder for a game', () => {
  test('the right game', async () => {
    const picked = dir('swkotor', k1Install());
    expect((await checkGameFolder(picked, 'kotor')).root).toBe(picked);
  });

  test('the other game: reported, with its install to open there', async () => {
    const picked = dir('Knights of the Old Republic II', tslInstall());
    const result = await checkGameFolder(picked, 'kotor');
    expect(result.problem).toEqual({ kind: 'other-game', folder: 'Knights of the Old Republic II', game: 'tsl' });
    expect(result.otherGameRoot).toBe(picked);
  });

  test('a folder holding both games resolves to this page’s game', async () => {
    const both = () => dir('LucasArts', { 'Star Wars Knights of the Old Republic': k1Install(), 'Star Wars - KotOR2': tslInstall() });
    expect((await checkGameFolder(both(), 'kotor')).root?.name).toBe('Star Wars Knights of the Old Republic');
    expect((await checkGameFolder(both(), 'tsl')).root?.name).toBe('Star Wars - KotOR2');
  });

  test('two copies of this game still ask which one', async () => {
    const result = await checkGameFolder(dir('common', { swkotor: k1Install(), 'swkotor-gog': k1Install(), tsl: tslInstall() }), 'kotor');
    expect(result.problem).toEqual({ kind: 'several-installs', folder: 'common', installs: ['swkotor', 'swkotor-gog'] });
  });

  test('one level up with only the other game', async () => {
    const result = await checkGameFolder(dir('common', { 'Knights of the Old Republic II': tslInstall(), Steamworks: {} }), 'kotor');
    expect(result.problem).toEqual({ kind: 'other-game', folder: 'Knights of the Old Republic II', game: 'tsl' });
    expect(result.otherGameRoot?.name).toBe('Knights of the Old Republic II');
  });

  test('another BioWare game is not KotOR', async () => {
    expect((await checkGameFolder(dir('Jade Empire', jadeInstall()), 'tsl')).problem).toEqual({ kind: 'not-kotor', folder: 'Jade Empire' });
  });

  test('a damaged chitin.key', async () => {
    expect((await checkGameFolder(dir('swkotor', install('not a key')), 'kotor')).problem).toEqual({ kind: 'damaged', folder: 'swkotor' });
  });

  test('without a game, any install is accepted as before', async () => {
    expect((await checkGameFolder(dir('Jade Empire', jadeInstall()))).problem).toBeUndefined();
  });
});

describe('Mac installs inside a .app', () => {
  const app = (folder: string, files: Tree): Tree => ({ Contents: { 'Info.plist': 'x', MacOS: { game: 'x' }, [folder]: files } });
  const k1App = 'Knights of the Old Republic.app';
  const tslApp = 'KOTOR2.app';

  test.each([['Assets'], ['GameData'], ['Some Other Name']])('the .app itself, with the game in Contents/%s', async (folder) => {
    const result = await checkGameFolder(dir(k1App, app(folder, k1Install())), 'kotor');
    expect(result.root?.name).toBe(folder);
    expect(result.name).toBe(k1App);
  });

  test('the folder holding the .app', async () => {
    const result = await checkGameFolder(dir('swkotor', { [k1App]: app('Assets', k1Install()) }), 'kotor');
    expect(result.root?.name).toBe('Assets');
    expect(result.name).toBe(k1App);
  });

  test('two folders above the .app, with both games there', async () => {
    const common = () => dir('common', {
      swkotor: { [k1App]: app('Assets', k1Install()) },
      'Knights of the Old Republic II': { [tslApp]: app('GameData', tslInstall()) },
    });
    expect((await checkGameFolder(common(), 'kotor')).name).toBe(k1App);
    expect((await checkGameFolder(common(), 'tsl')).name).toBe(tslApp);
  });

  test('Contents, or the game folder inside it', async () => {
    expect((await checkGameFolder(dir('Contents', app('Assets', k1Install()).Contents as Tree), 'kotor')).root?.name).toBe('Assets');
    expect((await checkGameFolder(dir('GameData', tslInstall()), 'tsl')).root?.name).toBe('GameData');
  });

  test('the other game is named by its .app', async () => {
    const result = await checkGameFolder(dir('Games', { [tslApp]: app('GameData', tslInstall()) }), 'kotor');
    expect(result.problem).toEqual({ kind: 'other-game', folder: tslApp, game: 'tsl' });
    expect(result.otherGameRoot?.name).toBe('GameData');
    expect(result.otherGameName).toBe(tslApp);
  });

  test('the Steam layouts, and the shortcut Steam makes beside them', async () => {
    const common = {
      swkotor: { 'Knights of the Old Republic.app': { Contents: { Assets: k1Install() } } },
      'Knights of the Old Republic II': { 'KOTOR2.app': { Contents: { GameData: tslInstall() } } },
    };
    expect((await checkGameFolder(dir('common', common), 'kotor')).root?.name).toBe('Assets');
    expect((await checkGameFolder(dir('common', common), 'tsl')).root?.name).toBe('GameData');

    const shortcut = 'STAR WARS™ Knights of the Old Republic™.app';
    const { problem } = await checkGameFolder(dir(shortcut, { Contents: { 'Info.plist': 'x', MacOS: { 'run.sh': 'x' } } }), 'kotor');
    expect(problem).toEqual({ kind: 'app-without-game', folder: shortcut });
    expect(describeGameFolderProblem(problem!)).toContain('Browse local files');
  });

  test('an unrelated .app', async () => {
    expect((await checkGameFolder(dir('Safari.app', { Contents: { MacOS: {} } }), 'kotor')).problem).toEqual({ kind: 'app-without-game', folder: 'Safari.app' });
    expect((await checkGameFolder(dir('Broken.app', {}), 'kotor')).problem?.kind).toBe('app-without-game');
  });
});

describe('Firefox / Safari picks', () => {
  const pick = (files: Record<string, Uint8Array | string>) => buildWebKitDirectory(Object.entries(files).map(([path, data]) =>
    Object.assign(new Blob([data as BlobPart]), { name: path.split('/').pop() as string, webkitRelativePath: path })))! as any;
  const k1 = buildKey(k1Markers);
  const tsl = buildKey(tslMarkers);

  test('the .app, and the folder holding it', async () => {
    expect((await checkGameFolder(pick({ 'KOTOR.app/Contents/Assets/chitin.key': k1 }), 'kotor')).root?.name).toBe('Assets');
    expect((await checkGameFolder(pick({ 'swkotor/KOTOR.app/Contents/Assets/chitin.key': k1 }), 'kotor')).root?.name).toBe('Assets');
  });

  test('a folder holding both games opens this page’s game', async () => {
    const both = pick({ 'common/swkotor/chitin.key': k1, 'common/KotOR2/chitin.key': tsl });
    expect((await checkGameFolder(both, 'tsl')).root?.name).toBe('KotOR2');
  });

  test('a folder inside the install, or an unrelated one', async () => {
    expect((await checkGameFolder(pick({ 'Modules/end_m01aa.rim': 'x' }), 'kotor')).problem).toEqual({ kind: 'inside-install', folder: 'Modules' });
    expect((await checkGameFolder(pick({ 'Pictures/a.png': 'x' }), 'kotor')).problem).toEqual({ kind: 'not-install', folder: 'Pictures' });
  });
});

describe('desktop folders', () => {
  test('a .app on disk resolves to the path of the game folder inside it', async () => {
    const base = await mkdtemp(join(tmpdir(), 'kotorjs-'));
    try{
      const assets = join(base, 'KOTOR.app', 'Contents', 'Assets');
      await mkdir(assets, { recursive: true });
      await writeFile(join(assets, 'chitin.key'), buildKey(k1Markers));
      expect((await checkGameFolder(new PathDirectory(base), 'kotor')).root?.path).toBe(assets);
      expect((await checkGameFolder(new PathDirectory(join(base, 'KOTOR.app')), 'kotor')).root?.path).toBe(assets);
      expect((await checkGameFolder(new PathDirectory(assets), 'kotor')).root?.path).toBe(assets);
      expect((await checkGameFolder(new PathDirectory(join(base, 'gone')), 'kotor')).problem?.kind).toBe('unavailable');
    }finally{
      await rm(base, { recursive: true, force: true });
    }
  });

  test('desktop path names', () => {
    expect(problemForFolderName('StreamMusic').kind).toBe('inside-install');
    expect(problemForFolderName('Games').kind).toBe('not-install');
  });
});

describe('describeGameFolderProblem', () => {
  const problems: GameFolderProblem[] = [
    { kind: 'not-install', folder: 'Downloads' },
    { kind: 'inside-install', folder: 'data' },
    { kind: 'several-installs', folder: 'common', installs: ['a', 'b'] },
    { kind: 'other-game', folder: 'Knights of the Old Republic II', game: 'tsl' },
    { kind: 'not-kotor', folder: 'Jade Empire' },
    { kind: 'damaged', folder: 'swkotor' },
    { kind: 'denied' },
    { kind: 'storage' },
    { kind: 'unavailable', folder: 'swkotor' },
    { kind: 'unavailable' },
  ];
  test.each(problems)('%j has a message', (problem) => {
    const text = describeGameFolderProblem(problem);
    expect(text.length).toBeGreaterThan(20);
    expect(text).not.toMatch(/undefined/);
  });

  test('names the picked folder', () => {
    expect(describeGameFolderProblem({ kind: 'inside-install', folder: 'data' })).toContain('“data”');
  });

  test('names both games for the other game', () => {
    expect(describeGameFolderProblem({ kind: 'other-game', folder: 'x', game: 'tsl' }))
      .toBe('That folder is a Knights of the Old Republic II install, not Knights of the Old Republic.');
  });
});
