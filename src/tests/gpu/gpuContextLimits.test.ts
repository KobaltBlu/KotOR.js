/**
 * The device is asked for buffers as big as the graphics card allows.
 * @jest-environment node
 */
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { GPUContext } from '@gpu/core/GPUContext';

const GB = 1024 * 1024 * 1024;
const saved = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

describe('GPUContext buffer limits', () => {
  const requestDevice = jest.fn(async (descriptor: any) => ({
    features: new Set(), limits: descriptor.requiredLimits, lost: new Promise(() => {}), addEventListener() {}, destroy() {},
  }));

  beforeEach(() => {
    requestDevice.mockClear();
    const adapter = { features: new Set(), limits: { maxBufferSize: 4 * GB, maxStorageBufferBindingSize: 2 * GB }, info: {}, requestDevice };
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true, value: { gpu: { requestAdapter: async () => adapter, getPreferredCanvasFormat: () => 'bgra8unorm' } },
    });
  });

  afterEach(() => {
    if(saved) Object.defineProperty(globalThis, 'navigator', saved);
    else delete (globalThis as any).navigator;
  });

  it('asks for the largest buffers the adapter supports', async () => {
    await GPUContext.create(null);
    expect(requestDevice.mock.calls[0][0].requiredLimits).toEqual({ maxBufferSize: 4 * GB, maxStorageBufferBindingSize: 2 * GB });
  });

  it('keeps limits the caller asks for', async () => {
    await GPUContext.create(null, { requiredLimits: { maxBindGroups: 5, maxBufferSize: GB } });
    expect(requestDevice.mock.calls[0][0].requiredLimits).toEqual({ maxBufferSize: GB, maxStorageBufferBindingSize: 2 * GB, maxBindGroups: 5 });
  });
});
