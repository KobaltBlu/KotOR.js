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

type Tree = { [name: string]: Tree | string };

/** A directory handle over a plain object: strings are files, objects are folders. */
function dir(name: string, tree: Tree, opts: { throwOnList?: string } = {}): any {
  return {
    name,
    async *values(){
      if(opts.throwOnList) throw Object.assign(new Error('nope'), { name: opts.throwOnList });
      for(const [key, value] of Object.entries(tree)){
        yield { kind: typeof value === 'string' ? 'file' : 'directory', name: key };
      }
    },
    async getDirectoryHandle(child: string){
      const value = tree[child];
      if(!value || typeof value === 'string') throw Object.assign(new Error('missing'), { name: 'NotFoundError' });
      return dir(child, value);
    },
  };
}

const install = (): Tree => ({ 'chitin.key': 'k', 'dialog.tlk': 't', data: {}, modules: {}, override: {} });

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
});
