/**
 * @jest-environment node
 */
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';

const SERVER = pathToFileURL(path.resolve(__dirname, '../../../scripts/lib/serveFolders.mjs')).href;

/** Asks the server in a Node of its own, which can load it as the command does. Returns what each request was answered. */
const ask = (folder: string, requests: object[]) => new Promise<{ status: number; body: string }[]>((resolve, reject) => {
  const script = `
    import http from 'node:http';
    import { serveFolders } from ${JSON.stringify(SERVER)};
    const server = await serveFolders({ folders: { game: ${JSON.stringify(folder)} } });
    const { port } = new URL(server.url);
    const answers = [];
    for (const { path, method = 'GET', host = '127.0.0.1:' + port } of ${JSON.stringify(requests)}) {
      answers.push(await new Promise((resolve, reject) => http.request({ port, host: '127.0.0.1', path, method, headers: { host } }, (response) => {
        let body = '';
        response.on('data', (data) => { body += data; });
        response.on('end', () => resolve({ status: response.statusCode, body }));
      }).on('error', reject).end()));
    }
    await server.close();
    console.log(JSON.stringify(answers));`;
  execFile(process.execPath, ['--input-type=module', '-e', script], (error, out) => (error ? reject(error) : resolve(JSON.parse(out))));
});

describe('the folders the report command serves', () => {
  let root = '';
  beforeAll(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'serve-folders-'));
    fs.mkdirSync(path.join(root, 'game/data'), { recursive: true });
    fs.mkdirSync(path.join(root, 'game-other'));
    fs.writeFileSync(path.join(root, 'game/chitin.key'), '0123456789');
    fs.writeFileSync(path.join(root, 'secret.txt'), 'secret');
    fs.writeFileSync(path.join(root, 'game-other/secret.txt'), 'secret');
  });
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  it('lists a folder and reads a part of a file', async () => {
    const [list, part] = await ask(path.join(root, 'game'), [
      { path: '/folders/game/list?path=' }, { path: '/folders/game/read?path=chitin.key&start=2&end=5' },
    ]);
    expect(JSON.parse(list.body)).toMatchObject([{ name: 'chitin.key', isFolder: false, size: 10 }, { name: 'data', isFolder: true }]);
    expect(part).toEqual({ status: 200, body: '234' });
  });

  it('gives nothing from outside of it, and changes nothing', async () => {
    const answers = await ask(path.join(root, 'game'), [
      { path: `/folders/game/read?path=${encodeURIComponent('../secret.txt')}&start=0&end=6` },
      { path: `/folders/game/read?path=${encodeURIComponent('../game-other/secret.txt')}&start=0&end=6` },
      { path: `/folders/game/list?path=${encodeURIComponent('..')}` },
      { path: '/folders/other/list?path=' },
      { path: '/folders/__proto__/list?path=' },
      { path: '/folders/game/read?path=chitin.key&start=0&end=10', method: 'PUT' },
      { path: '/folders/game/read?path=chitin.key', method: 'DELETE' },
      // A page elsewhere that reaches this computer by a name of its own.
      { path: '/folders/game/list?path=', host: 'elsewhere.example' },
    ]);
    expect(answers.map(({ status }) => status)).toEqual([403, 403, 403, 403, 403, 405, 405, 403]);
    expect(answers.some(({ body }) => body.includes('secret'))).toBe(false);
    expect(fs.readFileSync(path.join(root, 'game/chitin.key'), 'utf8')).toBe('0123456789');
  });
});
