import type { INIConfig } from "@engine/runtime/INIConfig";
import { TextureLoader } from "@engine/loaders/TextureLoader";
import { TextureLoaderState } from "@engine/loaders/TextureLoaderState";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { FeedbackMessageManager } from "@engine/managers/FeedbackMessageManager";

/**
 * Options the engine keeps outside the INI, set from the saved INI at startup
 * so the game runs with what the options menus show. Everything else the
 * menus save is read from the INI where it is used.
 */
export const INI_TEXTURE_QUALITY = 'Graphics Options.Texture Quality';
export const INI_ANISOTROPY = 'Graphics Options.Anisotropy';
export const INI_FORCE_SOFTWARE = 'Sound Options.Force Software';

export const DEFAULT_ANISOTROPY = 1;
export const MAX_ANISOTROPY = 16;
export const DEFAULT_TEXTURE_QUALITY = 0;
/** texpacks.2da: 0 Low (tpc), 1 Medium (tpb), 2 High (tpa). */
export const MAX_TEXTURE_QUALITY = 2;

/** An anisotropy level on the menu's ladder: a power of two in 1..max. */
export function normalizeAnisotropy(value: unknown, max = MAX_ANISOTROPY): number {
  const level = Math.max(1, Math.floor(Number(value) || DEFAULT_ANISOTROPY));
  let pow = 1;
  while(pow * 2 <= level && pow < MAX_ANISOTROPY){
    pow *= 2;
  }
  return Math.min(pow, Math.max(1, max));
}

/** A texture pack index in 0..max (the default when missing or unreadable). */
export function normalizeTextureQuality(value: unknown, max = MAX_TEXTURE_QUALITY): number {
  if(value === undefined || value === null || value === '') return DEFAULT_TEXTURE_QUALITY;
  const n = Math.floor(Number(value));
  if(!Number.isFinite(n)) return DEFAULT_TEXTURE_QUALITY;
  return Math.min(Math.max(0, max), Math.max(0, n));
}

/** Force Software turns the EAX environment (reverb) off. */
export function isForceSoftware(ini: Pick<INIConfig, 'getProperty'> | null | undefined): boolean {
  return Number(ini?.getProperty(INI_FORCE_SOFTWARE)) === 1;
}

/** Set the engine's copies of the saved options; call once the INI has loaded, before textures load. */
export function applyIniStartupOptions(ini: INIConfig): void {
  TextureLoaderState.TextureQuality = normalizeTextureQuality(ini.getProperty(INI_TEXTURE_QUALITY));
  TextureLoader.Anisotropy = normalizeAnisotropy(ini.getProperty(INI_ANISOTROPY));
  AudioEngine.ForceSoftware = isForceSoftware(ini);
  FeedbackMessageManager.INIConfig = ini;
  FeedbackMessageManager.Init();
}
