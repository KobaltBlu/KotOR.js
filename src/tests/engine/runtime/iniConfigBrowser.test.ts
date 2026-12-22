/**
 * In the browser the game folder's INI is read but never written: saves keep
 * only the changes, in localStorage, over the folder's INI and the defaults.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const files: Record<string, string> = {};
jest.mock('@core/filesystem/GameFileSystem', () => ({
  GameFileSystem: {
    readFile: jest.fn(async (path: string) => {
      if (!(path in files)) throw new Error('Failed to read file');
      return new TextEncoder().encode(files[path]);
    }),
    writeFile: jest.fn(async () => true),
  },
}));
jest.mock('@core/utility/ApplicationProfile', () => ({ ApplicationProfile: { ENV: 'BROWSER' } }));

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string): void => void store.set(k, v),
};

import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { INIConfig } from '@engine/runtime/INIConfig';

const defaults = { 'Graphics Options': { Anisotropy: '1', 'Texture Quality': '2', Brightness: '57' } };
const KEY = 'kotor_ini_config_swkotor_ini';

describe('INIConfig (browser)', () => {
  beforeEach(() => {
    store.clear();
    for (const k of Object.keys(files)) delete files[k];
  });

  it('reads the game folder INI over the defaults', async () => {
    files['swkotor.ini'] = '[Graphics Options]\r\nAnisotropy=8\r\n';
    const ini = new INIConfig('swkotor.ini', defaults);
    await ini.load();
    expect(ini.getProperty('Graphics Options.Anisotropy')).toBe(8);
    expect(ini.getProperty('Graphics Options.Texture Quality')).toBe('2');
  });

  it('keeps the defaults when the folder has no INI', async () => {
    const ini = new INIConfig('swkotor.ini', defaults);
    await ini.load();
    expect(ini.getProperty('Graphics Options.Anisotropy')).toBe('1');
  });

  it('saves only the changes to localStorage, never to the folder', async () => {
    files['swkotor.ini'] = '[Graphics Options]\r\nAnisotropy=8\r\n';
    const ini = new INIConfig('swkotor.ini', defaults);
    await ini.load();
    ini.setProperty('Graphics Options.Brightness', 70);
    ini.setProperty('Graphics Options.Anisotropy', 8);
    await ini.save();
    expect(GameFileSystem.writeFile).not.toHaveBeenCalled();
    const saved = store.get(KEY)!;
    expect(saved).toContain('Brightness=70');
    expect(saved).not.toContain('Anisotropy');
    expect(saved).not.toContain('Texture Quality');

    // A later edit to the folder's INI still shows through for keys the player never changed.
    files['swkotor.ini'] = '[Graphics Options]\r\nAnisotropy=16\r\n';
    const next = new INIConfig('swkotor.ini', defaults);
    await next.load();
    expect(next.getProperty('Graphics Options.Anisotropy')).toBe(16);
    expect(next.getProperty('Graphics Options.Brightness')).toBe(70);
  });
});
