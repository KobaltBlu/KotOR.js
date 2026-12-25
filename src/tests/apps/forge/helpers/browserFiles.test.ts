import { describe, expect, jest, test } from '@jest/globals';

const answers: Array<string | undefined> = [];
const told: string[] = [];
jest.mock('@apps/forge/messages/ForgeMessages', () => ({
  askText: async () => answers.shift(),
  notifyInfo: (text: string) => { told.push(text); },
  notifyError: (text: string) => { told.push(text); },
}));

import { installFilePickers, isPickedFile, PickedFileHandle } from '@apps/forge/helpers/browserFiles';

describe('file pickers for browsers without them', () => {
  test('the browser\'s own are left alone', () => {
    const own = () => undefined;
    const page: any = { showOpenFilePicker: own };
    installFilePickers(page);
    expect(page.showOpenFilePicker).toBe(own);
    expect(typeof page.showSaveFilePicker).toBe('function');
  });

  test('saving downloads the file under the name that was typed', async () => {
    const page: any = {};
    installFilePickers(page);
    const link: any = { click: jest.fn() };
    (globalThis as any).document = { createElement: () => link };
    jest.useFakeTimers();
    answers.push('k_new.nss');
    const handle = await page.showSaveFilePicker({ suggestedName: 'k_old.nss' });
    const stream = await handle.createWritable();
    await stream.write(new Uint8Array([1, 2, 3]));
    await stream.close();
    expect(link.download).toBe('k_new.nss');
    expect(link.click).toHaveBeenCalledTimes(1);
    expect(new Uint8Array(await (await handle.getFile()).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]));
    expect(told.pop()).toContain('downloads');
    jest.useRealTimers();
    delete (globalThis as any).document;
  });

  test('closing the question is a cancel', async () => {
    const page: any = {};
    installFilePickers(page);
    answers.push(undefined);
    await expect(page.showSaveFilePicker()).rejects.toMatchObject({ name: 'AbortError' });
  });

  test('can tell its own files from the browser\'s', () => {
    expect(isPickedFile(new PickedFileHandle('a.txt'))).toBe(true);
    expect(isPickedFile({ kind: 'file' })).toBe(false);
    expect(isPickedFile(undefined)).toBe(false);
  });
});
