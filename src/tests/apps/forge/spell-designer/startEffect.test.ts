/**
 * What goes into the project when an effect is begun.
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import fs from 'fs';
import path from 'path';

jest.mock('@apps/forge/KotOR', () => jest.requireActual('./modelsOnly'));
jest.mock('@apps/forge/ProjectFileSystem', () => ({
  ProjectFileSystem: { mkdir: async () => true, locate: async (): Promise<undefined> => undefined, writeFile: async () => true, hasRoot: () => true },
}));
jest.mock('@apps/forge/combat-sim/ProjectTables', () => ({
  write: async (path: string, bytes: Uint8Array) => jest.requireMock<typeof import('@apps/forge/ProjectFileSystem')>('@apps/forge/ProjectFileSystem').ProjectFileSystem.writeFile(path, bytes),
  ProjectTables: class {},
}));

import * as KotOR from '@apps/forge/KotOR';
import { readPng } from '@apps/forge/image/pngIo';
import { ProjectFileSystem } from '@apps/forge/ProjectFileSystem';
import { ECLIPSE, effectNameProblem, freeEffectName, startEmpty, startFromEclipse } from '@apps/forge/spell-designer/startEffect';
import { toTga } from '@apps/forge/spell-designer/toTga';

const PICTURES = path.resolve(__dirname, '../../../../assets/forge/effects/eclipse');
const files = new Map<string, Uint8Array>();
const { fetch } = globalThis;

beforeEach(() => {
  files.clear();
  jest.spyOn(ProjectFileSystem, 'mkdir').mockResolvedValue(true);
  jest.spyOn(ProjectFileSystem, 'locate').mockImplementation(async (name: string) => [...files.keys()].find((each) => each.toLowerCase().endsWith(`/${name}`)));
  jest.spyOn(ProjectFileSystem, 'writeFile').mockImplementation(async (name: string, bytes: Uint8Array) => {
    files.set(name, bytes);
    return true;
  });
  globalThis.fetch = (async (url: string) => ({ ok: true, arrayBuffer: async () => new Uint8Array(fs.readFileSync(path.join(PICTURES, url))).buffer })) as unknown as typeof fetch;
});
afterEach(() => {
  jest.restoreAllMocks();
  globalThis.fetch = fetch;
});

const modelIn = (name: string) => KotOR.OdysseyModel.FromBuffers(files.get(`Override/${name}.mdl`)!, files.get(`Override/${name}.mdx`)!, { preserveSourceBinary: false });

describe('Eclipse', () => {
  it('comes with its model and every picture', async () => {
    expect(await startFromEclipse([])).toBe('Override/v_eclipse.mdl');
    expect([...files.keys()].sort()).toEqual([
      'Override/v_eclipse.mdl', 'Override/v_eclipse.mdx',
      ...ECLIPSE.pictures.flatMap(({ name }) => [`Override/${name}.tga`, `Override/${name}.txi`]),
    ].sort());
    expect(modelIn('v_eclipse').nodes.size).toBe(KotOR.parseOdysseyModelAscii(ECLIPSE.model).nodes.size);
  });

  it('takes another name for a second copy, and leaves pictures that are there alone', async () => {
    await startFromEclipse([]);
    const mine = new Uint8Array([1]);
    files.set('Override/fx_eclmote.tga', mine);
    expect(await startFromEclipse(['V_ECLIPSE'])).toBe('Override/v_eclipse_2.mdl');
    expect(KotOR.modelName(modelIn('v_eclipse_2'))).toBe('v_eclipse_2');
    expect(files.get('Override/fx_eclmote.tga')).toBe(mine);
  });

  it('has pictures that the game can read, just as they were drawn', () => {
    for (const { name } of ECLIPSE.pictures) {
      const { width, height, pixels } = readPng(new Uint8Array(fs.readFileSync(path.join(PICTURES, `${name}.png`))));
      expect([Math.log2(width) % 1, Math.log2(height) % 1]).toEqual([0, 0]);
      const file = toTga(pixels, width, height);
      const size = file[16] / 8;
      expect(file).toHaveLength(18 + width * height * size);
      expect(size).toBe(name === 'fx_ecldisc' ? 4 : 3);
      const isSame = pixels.every((value, i) => {
        const channel = i % 4;
        if (channel === 3 && size === 3) return value === 255;
        const pixel = i >> 2;
        const row = height - 1 - Math.floor(pixel / width);
        return file[18 + (row * width + pixel % width) * size + [2, 1, 0, 3][channel]] === value;
      });
      expect(isSame).toBe(true);
    }
  });
});

describe('an empty effect', () => {
  it('has a name of its own and nothing in it', async () => {
    expect(await startEmpty('V_Mine')).toBe('Override/v_mine.mdl');
    const model = modelIn('v_mine');
    expect(model.rootNode.children).toHaveLength(0);
    expect(model.animations.map(({ name }) => name)).toEqual(['impact']);
  });

  it('can only have a name the games can use', () => {
    expect(effectNameProblem('v_mine', [])).toBeUndefined();
    expect(effectNameProblem('v mine', [])).toContain('letters');
    expect(effectNameProblem('v_12345678901234567', [])).toContain('16');
    expect(effectNameProblem('1_mine', [])).toContain('letter');
    expect(effectNameProblem('V_Mine', ['v_mine'])).toContain('already');
    expect(freeEffectName('v_1234567890123', ['v_1234567890123'])).toBe('v_1234567890123_2'.slice(0, 14) + '_2');
  });
});
