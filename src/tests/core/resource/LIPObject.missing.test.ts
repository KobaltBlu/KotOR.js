/**
 * A voiced line with no lip file (droids, computers) loads no lips without
 * logging an error; other load failures are still reported.
 * @jest-environment node
 */
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { ResourceLoader, ResourceNotFoundError, isResourceNotFoundError } from '@core/loaders/ResourceLoader';
import { LIPObject } from '@core/resource/LIPObject';

afterEach(() => jest.restoreAllMocks());

describe('LIPObject.Load', () => {
  it('a missing lip file resolves to undefined without an error', async () => {
    jest.spyOn(ResourceLoader, 'loadResource').mockRejectedValue(new ResourceNotFoundError(3004, '001comcon008'));
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(LIPObject.Load('001comcon008')).resolves.toBeUndefined();
    expect(error).not.toHaveBeenCalled();
  });

  it('other failures are still logged', async () => {
    jest.spyOn(ResourceLoader, 'loadResource').mockRejectedValue(new Error('disk read failed'));
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(LIPObject.Load('x')).resolves.toBeUndefined();
    expect(error).toHaveBeenCalledTimes(1);
  });
});

describe('ResourceNotFoundError', () => {
  it('keeps the old message and is recognised', () => {
    const e = new ResourceNotFoundError(3004, 'abc');
    expect(e.message).toBe('Resource not found: ResRef: abc ResId: 3004');
    expect(isResourceNotFoundError(e)).toBe(true);
    expect(isResourceNotFoundError(new Error(e.message))).toBe(false);
  });

  it('is what loadResource throws for an unknown resource', async () => {
    jest.spyOn(ResourceLoader as any, 'searchKeyTable').mockResolvedValue(undefined);
    jest.spyOn(ResourceLoader as any, 'searchModuleArchives').mockResolvedValue(undefined);
    jest.spyOn(ResourceLoader, 'getCache').mockReturnValue(undefined as any);
    await expect(ResourceLoader.loadResource(3004, 'nolip')).rejects.toBeInstanceOf(ResourceNotFoundError);
  });
});
