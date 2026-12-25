import { expect, test } from '@jest/globals';
import { isMissingPathError } from '@core/filesystem/GameFileSystem';

test('knows a missing file by its code, its name or, from Electron, its message', () => {
  expect(isMissingPathError(Object.assign(new Error('x'), { code: 'ENOENT' }))).toBe(true);
  expect(isMissingPathError(Object.assign(new Error('x'), { name: 'NotFoundError' }))).toBe(true);
  expect(isMissingPathError(new Error("ENOENT: no such file or directory, stat 'C:\\a'"))).toBe(true);
  expect(isMissingPathError(new Error("Error: ENOTDIR: not a directory, open 'C:\\a'"))).toBe(true);
});

test('does not take other failures for a missing file', () => {
  expect(isMissingPathError(new Error("EACCES: permission denied, open 'C:\\ENOENT: '"))).toBe(false);
  expect(isMissingPathError(Object.assign(new Error('ENOENT: x'), { code: 'EACCES' }))).toBe(false);
  expect(isMissingPathError(null)).toBe(false);
});
