/**
 * Profiles are saved with the artwork paths of the version that saved them.
 * Those images can move or disappear, so what this version ships must win, and
 * every profile needs a backdrop: a drawn scene or an image that exists.
 */
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as fs from 'fs';
import * as path from 'path';
import { ConfigClient } from '@core/filesystem/ConfigClient';
import { Launcher } from '@apps/launcher/context/Launcher';
import { LauncherConfig as kotor } from '@apps/launcher/profiles/kotor';
import { LauncherConfig as tsl } from '@apps/launcher/profiles/tsl';
import { LauncherConfig as forge } from '@apps/launcher/profiles/forge';

const shipped = { kotor: { ...kotor }, tsl: { ...tsl }, forge: { ...forge } };

describe('launcher profile artwork', () => {
  beforeEach(() => {
    jest.spyOn(ConfigClient, 'save').mockImplementation(async () => undefined as any);
    Launcher.AppProfiles = {} as any;
    ConfigClient.options = { Profiles: {
      kotor: { ...kotor, background: 'https://example.test/gone.jpg', background_fallback: './images/gone.jpg', directory: 'C:/Games/KotOR' },
      tsl: { ...tsl, background: 'https://example.test/gone.jpg' },
      forge: { ...forge },
    } };
  });

  it('replaces saved artwork with the shipped artwork and keeps the rest', () => {
    Launcher.ensureGameProfileSlots();
    const profile = Launcher.AppProfiles.kotor;
    expect(profile.background).toBeUndefined();
    expect(profile.scene).toBe('taris');
    expect(profile.background_fallback).toBeUndefined();
    expect(profile.directory).toBe('C:/Games/KotOR');
    expect(Launcher.AppProfiles.tsl.background).toBeUndefined();
  });

  it.each(Object.entries(shipped))('ships a backdrop for %s', (_key, profile: any) => {
    if(profile.scene){
      expect(['taris', 'malachor']).toContain(profile.scene);
      return;
    }
    expect(profile.background).toMatch(/^\.\/images\//);
    expect(fs.existsSync(path.join('src/assets/launcher', profile.background))).toBe(true);
  });
});
