/**
 * @jest-environment node
 *
 * When a remembered game folder only needs the browser's permission again,
 * the grant modal offers a one-click reconnect instead of the folder picker.
 */
import { describe, expect, jest, test } from '@jest/globals';

jest.mock('idb-keyval', () => ({ get: jest.fn(), set: jest.fn(), del: jest.fn() }));
jest.mock('@core/filesystem/ConfigClient', () => ({ ConfigClient: { set: jest.fn(), save: jest.fn(), options: {} } }));

import { getReconnectableGameDirectory, requestGameDirectoryReconnect } from '@core/filesystem/gameDirectoryAccess';
import { VIRTUAL_GAME_HANDLE } from '@core/filesystem/handles/GameHandles';

function nativeHandle(state: PermissionState, request: PermissionState = 'granted') {
  return {
    name: 'swkotor',
    getDirectoryHandle: jest.fn(),
    getFileHandle: jest.fn(),
    queryPermission: jest.fn(async (_d: any) => state),
    requestPermission: jest.fn(async (_d: any) => request),
  };
}

describe('getReconnectableGameDirectory', () => {
  test('offers reconnect when the browser would ask again', async () => {
    const handle = nativeHandle('prompt');
    const target = await getReconnectableGameDirectory({ directory_handle: handle });
    expect(target).toMatchObject({ access: 'readwrite', name: 'swkotor' });
    expect(handle.queryPermission).toHaveBeenCalledWith({ mode: 'readwrite' });
  });

  test('asks for read only on a read-only profile', async () => {
    const handle = nativeHandle('prompt');
    const target = await getReconnectableGameDirectory({ directory_handle: handle, directory_access: 'readonly' });
    expect(target?.access).toBe('readonly');
    expect(handle.queryPermission).toHaveBeenCalledWith({ mode: 'read' });
  });

  test.each(['granted', 'denied'] as PermissionState[])('no reconnect when permission is %s', async (state) => {
    expect(await getReconnectableGameDirectory({ directory_handle: nativeHandle(state) })).toBeUndefined();
  });

  test('no reconnect without a stored folder, or for a Firefox / Safari pick', async () => {
    expect(await getReconnectableGameDirectory({})).toBeUndefined();
    expect(await getReconnectableGameDirectory(undefined)).toBeUndefined();
    const virtual = Object.assign(nativeHandle('prompt'), { [VIRTUAL_GAME_HANDLE]: true });
    expect(await getReconnectableGameDirectory({ directory_handle: virtual })).toBeUndefined();
    // A JSON stub left by a config merge is not a live handle.
    expect(await getReconnectableGameDirectory({ directory_handle: { name: 'swkotor' } })).toBeUndefined();
  });

  test('no reconnect when the permission check throws', async () => {
    const handle = nativeHandle('prompt');
    handle.queryPermission.mockRejectedValue(new Error('gone'));
    expect(await getReconnectableGameDirectory({ directory_handle: handle })).toBeUndefined();
  });
});

describe('requestGameDirectoryReconnect', () => {
  test('requests the profile mode and returns the result', async () => {
    const handle = nativeHandle('prompt', 'granted');
    const state = await requestGameDirectoryReconnect({ handle: handle as any, access: 'readonly', name: 'swkotor' });
    expect(state).toBe('granted');
    expect(handle.requestPermission).toHaveBeenCalledWith({ mode: 'read' });
  });

  test('treats a thrown request (no click, folder gone) as denied', async () => {
    const handle = nativeHandle('prompt');
    handle.requestPermission.mockRejectedValue(new DOMException('needs activation', 'SecurityError'));
    expect(await requestGameDirectoryReconnect({ handle: handle as any, access: 'readwrite', name: 'swkotor' })).toBe('denied');
  });
});
