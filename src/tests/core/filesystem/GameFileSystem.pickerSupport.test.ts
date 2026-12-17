/**
 * @jest-environment node
 *
 * Which folder access the game offers. A `showDirectoryPicker` without the
 * permission calls (an extension's stand-in, seen in Firefox) is not the real
 * picker: it can't keep or restore access, so it must not unlock full access.
 */
import { describe, expect, test } from '@jest/globals';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';

const permissions = { prototype: { queryPermission(){}, requestPermission(){} } };

describe('supportsNativeDirectoryPicker', () => {
  test('Chromium: picker plus permission calls', () => {
    expect(GameFileSystem.supportsNativeDirectoryPicker({ showDirectoryPicker(){}, FileSystemHandle: permissions })).toBe(true);
  });

  test('a stand-in picker without permission calls', () => {
    expect(GameFileSystem.supportsNativeDirectoryPicker({ showDirectoryPicker(){}, FileSystemHandle: { prototype: {} } })).toBe(false);
  });

  test('no picker', () => {
    expect(GameFileSystem.supportsNativeDirectoryPicker({ FileSystemHandle: permissions })).toBe(false);
  });
});
