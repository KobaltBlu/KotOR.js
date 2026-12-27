/**
 * On the desktop a save changes only the lines of the settings that changed;
 * the rest of the game's INI stays byte for byte.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

let file: Uint8Array | null = null;
let readError: any = null;
const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const text = () => String.fromCharCode(...file!);

jest.mock('@core/filesystem/GameFileSystem', () => ({
  GameFileSystem: {
    readFile: jest.fn(async () => {
      if (readError) throw readError;
      return file;
    }),
    writeFile: jest.fn(async (_: string, data: Uint8Array) => { file = data; return true; }),
  },
}));
jest.mock('@core/utility/ApplicationProfile', () => ({ ApplicationProfile: { ENV: 'ELECTRON' } }));

import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import { INIConfig } from '@engine/runtime/INIConfig';

const defaults = { 'Graphics Options': { Anisotropy: '1', Brightness: '57' }, 'Sound Options': { 'Music Volume': '85' } };
const load = async () => {
  const ini = new INIConfig('swkotor.ini', defaults);
  await ini.load();
  return ini;
};

beforeEach(() => {
  jest.spyOn(console, 'error').mockImplementation(() => {});
  (GameFileSystem.writeFile as jest.Mock).mockClear();
  readError = null;
  file = bytes('; my notes \xe9\r\n[Graphics Options]\r\nWidth=800\r\nAnisotropy=8\r\n\r\n[Movies]\r\nX=1');
});

describe('INIConfig (desktop)', () => {
  it('changes a line in place, adds a key at the top of its section and a section at the end', async () => {
    const ini = await load();
    ini.setProperty('Graphics Options.Anisotropy', 4);
    ini.setProperty('Graphics Options.Brightness', 70);
    ini.setProperty('Sound Options.Music Volume', 10);
    await ini.save();
    expect(text()).toBe('; my notes \xe9\r\n[Graphics Options]\r\nBrightness=70\r\nWidth=800\r\nAnisotropy=4\r\n\r\n[Movies]\r\nX=1\r\n\r\n[Sound Options]\r\nMusic Volume=10\r\n');
    await ini.save();
    expect(GameFileSystem.writeFile).toHaveBeenCalledTimes(1);
  });

  it('takes out the line of a removed setting', async () => {
    const ini = await load();
    ini.deleteProperty('Graphics Options.Width');
    await ini.save();
    expect(text()).toBe('; my notes \xe9\r\n[Graphics Options]\r\nAnisotropy=8\r\n\r\n[Movies]\r\nX=1');
  });

  it('leaves a file it cannot read alone, and starts a missing one', async () => {
    readError = Object.assign(new Error('busy'), { code: 'EBUSY' });
    const ini = await load();
    ini.setProperty('Graphics Options.Anisotropy', 4);
    await ini.save();
    expect(GameFileSystem.writeFile).not.toHaveBeenCalled();
    readError = Object.assign(new Error('none'), { code: 'ENOENT' });
    await ini.save();
    expect(text()).toBe('[Graphics Options]\r\nAnisotropy=4\r\n');
  });

  it('reads names as written, the first of a name, and the digits a value starts with', async () => {
    file = bytes('[A]\nOne=1 ; on\nOne=2\none=3\nTwo =4\nThree=057\nName=Dara 2\n[A]\nFour=4\n');
    const ini = await load();
    expect(ini.getProperty('A')).toEqual({ One: 1, one: 3, 'Two ': 4, Three: 57, Name: 'Dara 2' });
  });
});
