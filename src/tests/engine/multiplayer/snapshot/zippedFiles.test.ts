/** @jest-environment node */
import { expect, it } from '@jest/globals';
import { unzipFiles, zipFiles } from '@engine/multiplayer/snapshot/zippedFiles';

const files = new Map([['global_mp.mod', new Uint8Array(200000).fill(7)], ['m01aa_mp.mod', new Uint8Array([1, 2])]]);

it('gives the same files back, and is smaller on the way', async () => {
  const zipped = await zipFiles(files);
  expect(zipped.length).toBeLessThan(5000);
  const back = await unzipFiles(zipped);
  expect([...back.keys()]).toEqual([...files.keys()]);
  for(const [name, data] of files) expect(Buffer.compare(Buffer.from(back.get(name)), Buffer.from(data))).toBe(0);
});

it('works for a host without mods', async () => {
  expect((await unzipFiles(await zipFiles(new Map()))).size).toBe(0);
});

it('refuses what is damaged', async () => {
  const zipped = await zipFiles(files);
  zipped.fill(0, 20, 60);
  await expect(unzipFiles(zipped)).rejects.toBeDefined();
});
