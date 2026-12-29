import { expect, test } from '@jest/globals';
import { RecentProject } from '@apps/forge/RecentProject';

test('a project opened by its path is listed by its folder', () => {
  expect(new RecentProject({ path: 'C:/mods/dan13' }).getDisplayName()).toBe('dan13');
  expect(new RecentProject({ path: 'C:\\mods\\dan13\\' }).getDisplayName()).toBe('dan13');
  expect(new RecentProject({ name: 'dan13', virtual: true }).getDisplayName()).toBe('dan13 (virtual)');
  expect(new RecentProject().getDisplayName()).toBe('Unknown Project');
});
