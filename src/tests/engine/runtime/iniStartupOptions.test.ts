/**
 * The saved INI options the engine keeps its own copies of are applied at startup.
 * @jest-environment node
 */
import { describe, expect, it, jest } from '@jest/globals';

const textureLoader = { Anisotropy: 8 };
const textureLoaderState = { TextureQuality: 2 };
const audioEngine = { ForceSoftware: false, EAXLevel: 3, SetBias2D3D: jest.fn() };
const feedback = { INIConfig: undefined as unknown, Init: jest.fn() };
jest.mock('@engine/loaders/TextureLoader', () => ({ TextureLoader: textureLoader }));
jest.mock('@engine/loaders/TextureLoaderState', () => ({ TextureLoaderState: textureLoaderState }));
jest.mock('@engine/audio/AudioEngine', () => ({ AudioEngine: audioEngine }));
jest.mock('@engine/managers/FeedbackMessageManager', () => ({ FeedbackMessageManager: feedback }));

import {
  applyIniStartupOptions,
  INI_ANISOTROPY,
  INI_BIAS_2D3D,
  INI_EAX,
  INI_FORCE_SOFTWARE,
  INI_TEXTURE_QUALITY,
  isForceSoftware,
  normalizeAnisotropy,
  normalizeEaxLevel,
  normalizeTextureQuality,
} from '@engine/runtime/iniStartupOptions';

const iniOf = (values: Record<string, unknown>) => ({ getProperty: (key: string) => values[key] }) as any;

describe('iniStartupOptions', () => {
  it('snaps anisotropy down to the menu ladder', () => {
    expect(normalizeAnisotropy(undefined)).toBe(1);
    expect(normalizeAnisotropy('16')).toBe(16);
    expect(normalizeAnisotropy(12)).toBe(8);
    expect(normalizeAnisotropy(64)).toBe(16);
    expect(normalizeAnisotropy(0)).toBe(1);
    expect(normalizeAnisotropy(16, 4)).toBe(4);
  });

  it('keeps texture quality to the texture packs', () => {
    expect(normalizeTextureQuality(undefined)).toBe(0);
    expect(normalizeTextureQuality('1')).toBe(1);
    expect(normalizeTextureQuality(7)).toBe(2);
    expect(normalizeTextureQuality(-1)).toBe(0);
    expect(normalizeTextureQuality('x')).toBe(0);
  });

  it('reads Force Software', () => {
    expect(isForceSoftware(iniOf({ [INI_FORCE_SOFTWARE]: 1 }))).toBe(true);
    expect(isForceSoftware(iniOf({ [INI_FORCE_SOFTWARE]: '0' }))).toBe(false);
    expect(isForceSoftware(null)).toBe(false);
  });

  it('keeps the EAX level to 0..3, the highest by default', () => {
    expect(normalizeEaxLevel(undefined)).toBe(3);
    expect(normalizeEaxLevel('0')).toBe(0);
    expect(normalizeEaxLevel(2)).toBe(2);
    expect(normalizeEaxLevel(9)).toBe(3);
    expect(normalizeEaxLevel(-1)).toBe(0);
  });

  it('applies the saved options to the engine at startup', () => {
    const ini = iniOf({ [INI_ANISOTROPY]: 16, [INI_TEXTURE_QUALITY]: 1, [INI_FORCE_SOFTWARE]: 1, [INI_EAX]: 1, [INI_BIAS_2D3D]: 1.5 });
    applyIniStartupOptions(ini);
    expect(textureLoader.Anisotropy).toBe(16);
    expect(textureLoaderState.TextureQuality).toBe(1);
    expect(audioEngine.ForceSoftware).toBe(true);
    expect(audioEngine.EAXLevel).toBe(1);
    expect(audioEngine.SetBias2D3D).toHaveBeenCalledWith(1.5);
    expect(feedback.INIConfig).toBe(ini);
    expect(feedback.Init).toHaveBeenCalledTimes(1);
  });
});
