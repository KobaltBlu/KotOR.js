import type { INIConfig } from "@engine/runtime/INIConfig";
import { TextureLoader } from "@engine/loaders/TextureLoader";
import { TextureLoaderState } from "@engine/loaders/TextureLoaderState";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { FeedbackMessageManager } from "@engine/managers/FeedbackMessageManager";
import { ResolutionManager } from "@engine/managers/ResolutionManager";
import type { IScreenResolution } from "@core/interface/graphics/IScreenResolution";

/**
 * Options the engine keeps outside the INI, set from the saved INI at startup
 * so the game runs with what the options menus show. Everything else the
 * menus save is read from the INI where it is used.
 */
export const INI_TEXTURE_QUALITY = 'Graphics Options.Texture Quality';
export const INI_ANISOTROPY = 'Graphics Options.Anisotropy';
export const INI_FORCE_SOFTWARE = 'Sound Options.Force Software';
export const INI_EAX = 'Sound Options.EAX';
export const INI_BIAS_2D3D = 'Sound Options.2D3D Bias';
export const INI_VOICES_2D = 'Sound Options.Number 2D Voices';
export const INI_VOICES_3D = 'Sound Options.Number 3D Voices';
export const INI_STREAM_ECHO = 'Sound Options.Environment Effects Streaming';
export const INI_SOUND_ECHO = 'Sound Options.Environment Effects Nonstreaming';

export const INI_WIDTH = 'Graphics Options.Width';
export const INI_HEIGHT = 'Graphics Options.Height';
/** 1 once a resolution was picked here. The original games write a width and height too, which don't count. */
export const INI_FIXED_RESOLUTION = 'Graphics Options.Fixed Resolution';

/** The highest EAX level (the browser's reverb supports them all). */
export const MAX_EAX_LEVEL = 3;
export const DEFAULT_EAX_LEVEL = MAX_EAX_LEVEL;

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

/** An EAX level in 0..MAX_EAX_LEVEL (the default when missing or unreadable). 0 turns the environment reverb off. */
export function normalizeEaxLevel(value: unknown): number {
  if(value === undefined || value === null || value === '') return DEFAULT_EAX_LEVEL;
  const n = Math.floor(Number(value));
  if(!Number.isFinite(n)) return DEFAULT_EAX_LEVEL;
  return Math.min(MAX_EAX_LEVEL, Math.max(0, n));
}

/** The INI's EAX level. */
export function readEaxLevel(ini: Pick<INIConfig, 'getProperty'> | null | undefined): number {
  return normalizeEaxLevel(ini?.getProperty(INI_EAX));
}

/** Remember the resolution picked; Auto Resolution leaves the width and height alone. */
export function storeResolution(ini: Pick<INIConfig, 'setProperty'>, resolution: IScreenResolution): void {
  ini.setProperty(INI_FIXED_RESOLUTION, resolution.isDynamicRes ? 0 : 1);
  if(resolution.isDynamicRes) return;
  ini.setProperty(INI_WIDTH, resolution.width);
  ini.setProperty(INI_HEIGHT, resolution.height);
}

/** The resolution picked in an earlier session, if there was one. */
export function readStoredResolution(ini: Pick<INIConfig, 'getProperty'>): IScreenResolution | undefined {
  if(Number(ini.getProperty(INI_FIXED_RESOLUTION)) !== 1) return undefined;
  const width = Number(ini.getProperty(INI_WIDTH));
  const height = Number(ini.getProperty(INI_HEIGHT));
  return ResolutionManager.getSupportedResolutions()
    .find((res) => !res.isDynamicRes && res.width === width && res.height === height);
}

/** Set the engine's copies of the saved options; call once the INI has loaded, before textures load. */
export function applyIniStartupOptions(ini: INIConfig): void {
  TextureLoaderState.TextureQuality = normalizeTextureQuality(ini.getProperty(INI_TEXTURE_QUALITY));
  TextureLoader.Anisotropy = normalizeAnisotropy(ini.getProperty(INI_ANISOTROPY));
  AudioEngine.ForceSoftware = isForceSoftware(ini);
  AudioEngine.EAXLevel = readEaxLevel(ini);
  AudioEngine.SetBias2D3D(parseFloat(ini.getProperty(INI_BIAS_2D3D)));
  AudioEngine.SetVoiceCounts(parseInt(ini.getProperty(INI_VOICES_2D)), parseInt(ini.getProperty(INI_VOICES_3D)));
  const isOn = (key: string) => (ini.getProperty(key) ?? '') === '' || !!parseInt(ini.getProperty(key));
  AudioEngine.SetEnvironmentEffects(isOn(INI_STREAM_ECHO), isOn(INI_SOUND_ECHO));
  const resolution = readStoredResolution(ini);
  if(resolution){
    ResolutionManager.screenResolution = resolution;
    ResolutionManager.recalculate();
  }
  FeedbackMessageManager.INIConfig = ini;
  FeedbackMessageManager.Init();
}
