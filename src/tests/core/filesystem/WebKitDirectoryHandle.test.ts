/**
 * @jest-environment node
 *
 * The webkitdirectory adapter: a game folder tree built from the picker's file
 * list, rooted at chitin.key, with case-insensitive lookups that always return
 * the same handle, and no way to write.
 */
import { describe, expect, test } from '@jest/globals';
import { buildWebKitGameDirectory, findGameRootPrefix } from '@core/filesystem/adapters/WebKitDirectoryHandle';
import { isVirtualGameHandle } from '@core/filesystem/handles/GameHandles';

const picked = (paths: string[]) => paths.map((p) => ({ name: p.split('/').pop() as string, webkitRelativePath: p }));

describe('findGameRootPrefix', () => {
  test('the picked folder itself', () => {
    expect(findGameRootPrefix(picked(['swkotor/chitin.key', 'swkotor/data/2da.bif']))).toEqual([]);
  });

  test('one level up (the user picked the parent folder)', () => {
    expect(findGameRootPrefix(picked(['common/swkotor/chitin.key', 'common/other/readme.txt']))).toEqual(['swkotor']);
  });

  test('no chitin.key, or too deep', () => {
    expect(findGameRootPrefix(picked(['photos/a.jpg']))).toBeUndefined();
    expect(findGameRootPrefix(picked(['a/b/c/chitin.key']))).toBeUndefined();
  });
});

describe('buildWebKitGameDirectory', () => {
  const files = picked([
    'SWKotOR/chitin.key',
    'SWKotOR/data/2da.bif',
    'SWKotOR/Modules/end_m01aa.rim',
    'SWKotOR/Override/Custom.utc',
  ]);
  const root = buildWebKitGameDirectory(files)!;

  test('is named after the install folder and marked as in-memory', () => {
    expect(root.name).toBe('SWKotOR');
    expect(isVirtualGameHandle(root)).toBe(true);
    expect(root.countFiles()).toBe(4);
  });

  test('looks up names without regard to case and keeps the original names', async () => {
    const modules = await root.getDirectoryHandle('modules');
    expect(modules.name).toBe('Modules');
    const rim = await modules.getFileHandle('END_M01AA.RIM');
    expect(rim.name).toBe('end_m01aa.rim');
    expect(await rim.getFile()).toBe(files[2]);
  });

  test('returns the same handle for repeated lookups', async () => {
    expect(await root.getDirectoryHandle('DATA')).toBe(await root.getDirectoryHandle('data'));
    const data = await root.getDirectoryHandle('data');
    expect(await data.getFileHandle('2da.bif')).toBe(await data.getFileHandle('2DA.BIF'));
  });

  test('lists directories and files', async () => {
    const names: string[] = [];
    for await (const entry of root.values()) names.push(`${entry.kind}:${entry.name}`);
    expect(names.sort()).toEqual(['directory:Modules', 'directory:Override', 'directory:data', 'file:chitin.key']);
  });

  test('misses are NotFoundError; any write is NotAllowedError', async () => {
    await expect(root.getFileHandle('dialog.tlk')).rejects.toMatchObject({ name: 'NotFoundError' });
    await expect(root.getDirectoryHandle('saves')).rejects.toMatchObject({ name: 'NotFoundError' });
    await expect(root.getFileHandle('new.txt', { create: true })).rejects.toMatchObject({ name: 'NotAllowedError' });
    await expect(root.getDirectoryHandle('saves', { create: true })).rejects.toMatchObject({ name: 'NotAllowedError' });
    await expect(root.removeEntry('chitin.key')).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(await root.queryPermission({ mode: 'readwrite' })).toBe('denied');
    expect(await root.queryPermission({ mode: 'read' })).toBe('granted');
  });

  test('roots at chitin.key when the parent folder was picked, dropping siblings', async () => {
    const nested = buildWebKitGameDirectory(picked(['Games/swkotor/chitin.key', 'Games/swkotor/data/a.bif', 'Games/notes.txt']))!;
    expect(nested.name).toBe('swkotor');
    expect(nested.countFiles()).toBe(2);
    await expect(nested.getFileHandle('notes.txt')).rejects.toMatchObject({ name: 'NotFoundError' });
  });

  test('undefined without chitin.key', () => {
    expect(buildWebKitGameDirectory(picked(['Pictures/a.png']))).toBeUndefined();
  });
});
