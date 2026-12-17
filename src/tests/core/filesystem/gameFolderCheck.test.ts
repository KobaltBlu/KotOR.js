/**
 * @jest-environment node
 *
 * Picking the game folder: the install itself works, the folder one level up
 * resolves to the install inside it, and every other pick gets a specific,
 * actionable reason instead of "chitin.key not found".
 */
import { describe, expect, test } from '@jest/globals';
import {
  checkGameFolder, describeGameFolderProblem, diagnoseWebKitPick, GameFolderProblem, problemForFolderName,
} from '@core/filesystem/gameFolderCheck';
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

describe('Firefox / Safari picks and folder names', () => {
  test('judged by the picked folder name', () => {
    expect(diagnoseWebKitPick([{ webkitRelativePath: 'Modules/end_m01aa.rim', name: 'end_m01aa.rim' }])).toEqual({ kind: 'inside-install', folder: 'Modules' });
    expect(diagnoseWebKitPick([{ webkitRelativePath: 'Pictures/a.png', name: 'a.png' }])).toEqual({ kind: 'not-install', folder: 'Pictures' });
    expect(diagnoseWebKitPick([])).toEqual({ kind: 'not-install', folder: '' });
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
