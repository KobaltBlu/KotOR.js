import { describe, expect, test } from '@jest/globals';
import { rankFiles } from '@apps/forge/search/rankFiles';

const names = (files: { name: string; scope?: string }[], query: string, limit = 10) =>
  rankFiles(files, query, limit).map((file) => `${file.scope ?? ''}:${file.name}`);

describe('rankFiles', () => {
  test('an exact name comes first, then names that start with it, then the rest', () => {
    const files = ['big_guard.utc', 'guard02.utc', 'guard.utc', 'g_u_a_r_d.utc', 'door.utd'].map((name) => ({ name }));
    expect(names(files, 'guard')).toEqual([':guard.utc', ':guard02.utc', ':big_guard.utc', ':g_u_a_r_d.utc']);
  });

  test('the project\'s copy comes before the game\'s', () => {
    expect(names([{ name: 'a.utc', scope: 'game' }, { name: 'a.utc', scope: 'project' }], 'A')).toEqual(['project:a.utc', 'game:a.utc']);
  });

  test('lists no more than asked for', () => {
    expect(names([{ name: 'a1' }, { name: 'a2' }, { name: 'a3' }], 'a', 2)).toHaveLength(2);
  });
});
