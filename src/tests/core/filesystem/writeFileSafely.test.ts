import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { writeFileSafely } from '@core/filesystem/writeFileSafely';

let folder: string;
const at = (name: string) => path.join(folder, name);
const read = (name: string) => fs.readFileSync(at(name), 'utf8');
const bytes = (text: string) => new TextEncoder().encode(text);
const fail = (code: string) => Object.assign(new Error(code), { code });

beforeEach(() => { folder = fs.mkdtempSync(path.join(os.tmpdir(), 'write-safely-')); });
afterEach(() => { jest.restoreAllMocks(); fs.rmSync(folder, { recursive: true }); });

test('makes a new file and replaces an old one, leaving nothing else behind', async () => {
  await writeFileSafely(at('a.2da'), bytes('one'));
  await writeFileSafely(at('a.2da'), bytes('two'));
  expect(read('a.2da')).toBe('two');
  expect(fs.readdirSync(folder)).toEqual(['a.2da']);
});

test('a write that fails halfway leaves the old file whole', async () => {
  fs.writeFileSync(at('a.2da'), 'old');
  const write = fs.promises.writeFile;
  jest.spyOn(fs.promises, 'writeFile').mockImplementation(async (file: any) => {
    await write(file, 'ha');
    throw fail('ENOSPC');
  });
  await expect(writeFileSafely(at('a.2da'), bytes('half'))).rejects.toThrow('ENOSPC');
  expect(read('a.2da')).toBe('old');
  expect(fs.readdirSync(folder)).toEqual(['a.2da']);
});

test.each([
  ['with a code', fail('EPERM')],
  // How it reaches the page in the Electron app.
  ['with only a message', new Error("EPERM: operation not permitted, rename 'a' -> 'b'")],
])('a file that cannot be replaced is written to where it is (error %s)', async (_, error) => {
  fs.writeFileSync(at('a.2da'), 'old');
  jest.spyOn(fs.promises, 'rename').mockRejectedValue(error);
  await writeFileSafely(at('a.2da'), bytes('new'));
  expect(read('a.2da')).toBe('new');
  expect(fs.readdirSync(folder)).toEqual(['a.2da']);
});

test('other names for the same file see the new contents', async () => {
  fs.writeFileSync(at('a.2da'), 'old');
  fs.linkSync(at('a.2da'), at('b.2da'));
  await writeFileSafely(at('a.2da'), bytes('new'));
  expect(read('b.2da')).toBe('new');
});

test('many writes at once each keep their own temporary file', async () => {
  await Promise.all([...'abcdefgh'].map((name) => writeFileSafely(at(name), bytes(name))));
  expect(fs.readdirSync(folder).map(read).join('')).toBe('abcdefgh');
});
