/**
 * Application session preferences for Forge.
 *
 * @file forgeSessionSettings.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import {
  asSettingsRecord,
  createForgeSettingsBag,
  sanitizeBoolean,
} from "@apps/forge/settings/forgeSettingsStore";

export const FORGE_SESSION_SETTINGS_KEY = "Forge.session";

export interface ForgeSessionSettings {
  restoreOpenTabs: boolean;
  confirmCloseUnsaved: boolean;
  explorerOpenOnLaunch: boolean;
  showFloatingMiniPlayer: boolean;
  /** When true, Ensign Trask's first-run tour will not auto-start. */
  traskTourCompleted: boolean;
}

export const DEFAULT_FORGE_SESSION_SETTINGS: ForgeSessionSettings = {
  restoreOpenTabs: true,
  confirmCloseUnsaved: true,
  explorerOpenOnLaunch: true,
  showFloatingMiniPlayer: false,
  traskTourCompleted: false,
};

export function sanitizeSessionSettings(value: unknown): ForgeSessionSettings {
  const raw = asSettingsRecord(value);
  return {
    restoreOpenTabs: sanitizeBoolean(raw.restoreOpenTabs, DEFAULT_FORGE_SESSION_SETTINGS.restoreOpenTabs),
    confirmCloseUnsaved: sanitizeBoolean(
      raw.confirmCloseUnsaved,
      DEFAULT_FORGE_SESSION_SETTINGS.confirmCloseUnsaved,
    ),
    explorerOpenOnLaunch: sanitizeBoolean(
      raw.explorerOpenOnLaunch,
      DEFAULT_FORGE_SESSION_SETTINGS.explorerOpenOnLaunch,
    ),
    showFloatingMiniPlayer: sanitizeBoolean(
      raw.showFloatingMiniPlayer,
      DEFAULT_FORGE_SESSION_SETTINGS.showFloatingMiniPlayer,
    ),
    traskTourCompleted: sanitizeBoolean(
      raw.traskTourCompleted,
      DEFAULT_FORGE_SESSION_SETTINGS.traskTourCompleted,
    ),
  };
}

export const forgeSessionSettings = createForgeSettingsBag({
  key: FORGE_SESSION_SETTINGS_KEY,
  eventName: "forge-session-settings-change",
  defaults: DEFAULT_FORGE_SESSION_SETTINGS,
  sanitize: sanitizeSessionSettings,
});

export function getSessionSettings(): ForgeSessionSettings {
  return forgeSessionSettings.get();
}

export function setSessionSettings(patch: Partial<ForgeSessionSettings>): ForgeSessionSettings {
  return forgeSessionSettings.set(patch);
}

export function shouldRestoreOpenTabs(restoreFlag: boolean, tabStates: unknown): boolean {
  return restoreFlag && Array.isArray(tabStates) && tabStates.length > 0;
}

/** The remembered tabs or files that belong to a game. Ones saved before games were noted belong to any. */
export function entriesOfGame<T extends { game?: string }>(stored: unknown, game: string): T[] {
  return (Array.isArray(stored) ? stored : []).filter((entry) => entry && (!entry.game || entry.game === game));
}

/** Replaces the remembered tabs or files of a game and keeps those of the other. */
export function withEntriesOfGame<T extends object>(stored: unknown, entries: T[], game: string): (T & { game: string })[] {
  const others = (Array.isArray(stored) ? stored : []).filter((entry) => entry?.game && entry.game !== game);
  return [...others, ...entries.map((entry) => ({ ...entry, game }))];
}
