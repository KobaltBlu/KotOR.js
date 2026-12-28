import { expect, test } from '@jest/globals';
import { pathParse } from '@apps/forge/helpers/PathParse';

test('gives the folder of a Windows path with its drive once', () => {
  expect(pathParse('C:\\mods\\out\\copy.utc')).toMatchObject({ root: 'C:', dir: 'C:/mods/out/', base: 'copy.utc', ext: 'utc' });
  expect(pathParse('C:/copy.utc')).toMatchObject({ root: 'C:', dir: 'C:', base: 'copy.utc' });
  expect(pathParse('C:/mods/')).toMatchObject({ dir: 'C:/mods/', base: '' });
});

test('gives the folder of other paths', () => {
  expect(pathParse('/mods/copy.utc')).toMatchObject({ root: '/', dir: '/mods/', base: 'copy.utc' });
  expect(pathParse('scripts/a.nss')).toMatchObject({ root: '', dir: 'scripts/', base: 'a.nss' });
  expect(pathParse('a.nss')).toMatchObject({ dir: '', base: 'a.nss' });
});
