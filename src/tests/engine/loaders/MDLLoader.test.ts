/**
 * @jest-environment node
 *
 * MDLLoader: concurrent loads share one read + parse, failures are not cached,
 * and source-byte preservation follows MDLLoader.preserveSourceBinary.
 */
import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';
import { MDLLoader } from '@engine/loaders/MDLLoader';
import { ResourceLoader } from '@core/loaders/ResourceLoader';
import { OdysseyModel } from '@engine/odyssey/OdysseyModel';

describe('MDLLoader', () => {
  beforeEach(() => {
    MDLLoader.loader.reset();
    MDLLoader.preserveSourceBinary = false;
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    MDLLoader.loader.reset();
    MDLLoader.preserveSourceBinary = false;
  });

  test('concurrent loads of one resref read and parse once', async () => {
    const read = jest.spyOn(ResourceLoader, 'loadResource').mockResolvedValue(new Uint8Array(4));
    const fake = {} as OdysseyModel;
    const parse = jest.spyOn(OdysseyModel, 'FromBuffers').mockReturnValue(fake);

    const [a, b, c] = await Promise.all([
      MDLLoader.loader.load('P_BastilaBB'),
      MDLLoader.loader.load('p_bastilabb'),
      MDLLoader.loader.load('p_bastilabb'),
    ]);
    expect(a).toBe(fake);
    expect(b).toBe(fake);
    expect(c).toBe(fake);
    expect(parse).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(2); // one MDL + one MDX

    // Cached afterwards.
    await MDLLoader.loader.load('p_bastilabb');
    expect(parse).toHaveBeenCalledTimes(1);
  });

  test('prefetch warms the cache for later loads', async () => {
    jest.spyOn(ResourceLoader, 'loadResource').mockResolvedValue(new Uint8Array(4));
    const parse = jest.spyOn(OdysseyModel, 'FromBuffers').mockImplementation(() => ({}) as OdysseyModel);
    await MDLLoader.loader.prefetch(['m01aa_01a', 'm01aa_02a', '', 'm01aa_01a']);
    expect(parse).toHaveBeenCalledTimes(2);
    await MDLLoader.loader.load('m01aa_02a');
    expect(parse).toHaveBeenCalledTimes(2);
  });

  test('forget drops models so the next load reads their files again', async () => {
    jest.spyOn(ResourceLoader, 'loadResource').mockResolvedValue(new Uint8Array(4));
    const parse = jest.spyOn(OdysseyModel, 'FromBuffers').mockImplementation(() => ({}) as OdysseyModel);
    const first = await MDLLoader.loader.load('m01aa_01a');
    await MDLLoader.loader.load('m01aa_02a');
    MDLLoader.loader.forget(['M01AA_01A', '']);
    const again = await MDLLoader.loader.load('m01aa_01a');
    expect(again).not.toBe(first);
    await MDLLoader.loader.load('m01aa_02a');
    expect(parse).toHaveBeenCalledTimes(3);
  });

  test('a draft stands in for the file until it is taken away', async () => {
    jest.spyOn(ResourceLoader, 'loadResource').mockResolvedValue(new Uint8Array(4));
    const file = {} as OdysseyModel;
    const draft = {} as OdysseyModel;
    jest.spyOn(OdysseyModel, 'FromBuffers').mockReturnValue(file);
    await MDLLoader.loader.load('v_spark');
    MDLLoader.loader.setDraft('V_Spark', draft);
    MDLLoader.loader.forget(['v_spark']);
    expect(await MDLLoader.loader.load('v_spark')).toBe(draft);
    MDLLoader.loader.setDraft('v_spark');
    expect(await MDLLoader.loader.load('v_spark')).toBe(file);
  });

  test('a failed load is not cached and can be retried', async () => {
    const read = jest.spyOn(ResourceLoader, 'loadResource')
      .mockRejectedValueOnce(new Error('missing'))
      .mockResolvedValue(new Uint8Array(4));
    const fake = {} as OdysseyModel;
    jest.spyOn(OdysseyModel, 'FromBuffers').mockReturnValue(fake);

    expect(await MDLLoader.loader.load('missing')).toBeUndefined();
    expect(await MDLLoader.loader.load('missing')).toBe(fake);
    expect(read.mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  test('a resource-not-found miss is remembered until the module archives change', async () => {
    const read = jest.spyOn(ResourceLoader, 'loadResource')
      .mockRejectedValue(new Error('Resource not found: ResRef: fx_shadow_m ResId: 2002'));
    const prevArchives = ResourceLoader.ModuleArchives;
    try{
      ResourceLoader.ModuleArchives = [];
      expect(await MDLLoader.loader.load('fx_shadow_m')).toBeUndefined();
      const calls = read.mock.calls.length;
      expect(await MDLLoader.loader.load('FX_SHADOW_M')).toBeUndefined();
      expect(read.mock.calls.length).toBe(calls);

      // A new module's archives may contain it.
      const fake = {} as OdysseyModel;
      read.mockResolvedValue(new Uint8Array(4));
      jest.spyOn(OdysseyModel, 'FromBuffers').mockReturnValue(fake);
      ResourceLoader.ModuleArchives = [];
      expect(await MDLLoader.loader.load('fx_shadow_m')).toBe(fake);
    }finally{
      ResourceLoader.ModuleArchives = prevArchives;
    }
  });

  test('an optional model that is not there loads as undefined without logging', async () => {
    jest.spyOn(ResourceLoader, 'loadResource')
      .mockRejectedValue(new Error('Resource not found: ResRef: fx_shadow_m ResId: 2002'));
    const error = console.error as jest.Mock;
    const warn = console.warn as jest.Mock;
    expect(await MDLLoader.loader.load('Fx_Shadow_M', { optional: true })).toBeUndefined();
    expect(error).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();

    // A required model that is missing is still reported.
    expect(await MDLLoader.loader.load('p_missing')).toBeUndefined();
    expect(error).toHaveBeenCalled();
  });

  test('an optional model that fails for another reason is still logged', async () => {
    jest.spyOn(ResourceLoader, 'loadResource').mockRejectedValue(new Error('bad archive'));
    expect(await MDLLoader.loader.load('fx_shadow_s', { optional: true })).toBeUndefined();
    expect(console.error).toHaveBeenCalled();
  });

  test('preserveSourceBinary is off for runtime loads and opt-in for tools', async () => {
    jest.spyOn(ResourceLoader, 'loadResource').mockResolvedValue(new Uint8Array(4));
    const parse = jest.spyOn(OdysseyModel, 'FromBuffers').mockImplementation(() => ({}) as OdysseyModel);

    await MDLLoader.loader.load('a');
    expect(parse.mock.calls[0][2]).toEqual({ preserveSourceBinary: false });

    MDLLoader.preserveSourceBinary = true;
    await MDLLoader.loader.load('b');
    expect(parse.mock.calls[1][2]).toEqual({ preserveSourceBinary: true });
  });
});
