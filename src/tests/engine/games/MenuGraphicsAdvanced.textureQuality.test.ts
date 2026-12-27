/**
 * Texture Quality takes effect when the screen is accepted: every texture
 * already loaded is loaded again.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

const ini: Record<string, unknown> = {};
const reloadTextures = jest.fn(async () => {});

jest.mock('@engine/runtime/GameState', () => ({
  GameState: { iniConfig: { getProperty: (key: string) => ini[key], setProperty: (key: string, value: unknown) => { ini[key] = value; }, save: jest.fn() } },
}));
jest.mock('@engine/runtime/ModuleLoadCoordinator', () => ({ ModuleLoadCoordinator: { ReloadTextures: () => reloadTextures() } }));
jest.mock('@engine/runtime/GameLoop', () => ({ GameLoop: { applyVSyncOption: () => {} } }));
jest.mock('@engine/render/OdysseyLightSettings', () => ({ OdysseyLightSettings: { applyVideoQualityLimits: () => {} } }));
jest.mock('@engine/loaders/TextureLoader', () => ({ TextureLoader: { onAnisotropyChanged: () => {} } }));
jest.mock('@engine/gui', () => ({ GameMenu: class {} }));

import { MenuGraphicsAdvanced } from '@engine/games/kotor/menu/MenuGraphicsAdvanced';
import { TextureLoaderState } from '@engine/loaders/TextureLoaderState';

const accept = (quality: number) => {
  const menu: any = new MenuGraphicsAdvanced();
  menu.draftTextureQuality = quality;
  menu.applyNewOptions();
};

describe('Texture Quality', () => {
  beforeEach(() => {
    ini['Graphics Options.Texture Quality'] = 2;
    TextureLoaderState.TextureQuality = 2;
    reloadTextures.mockClear();
  });

  it('loads every texture again when it changes', () => {
    accept(0);
    expect(TextureLoaderState.TextureQuality).toBe(0);
    expect(ini['Graphics Options.Texture Quality']).toBe(0);
    expect(reloadTextures).toHaveBeenCalledTimes(1);
  });

  it('loads nothing when it stays the same', () => {
    accept(2);
    expect(reloadTextures).not.toHaveBeenCalled();
  });
});
