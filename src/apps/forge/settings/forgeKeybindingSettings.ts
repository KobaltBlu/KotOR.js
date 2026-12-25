/**
 * The shortcuts the user chose, by command.
 *
 * @file forgeKeybindingSettings.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { asSettingsRecord, createForgeSettingsBag } from "@apps/forge/settings/forgeSettingsStore";

export interface ForgeKeybindingSettings {
  /** Command id to shortcut. An empty one leaves the command without any. */
  bindings: Record<string, string>;
}

export const forgeKeybindingSettings = createForgeSettingsBag<ForgeKeybindingSettings>({
  key: "Forge.keybindings",
  eventName: "forge-keybindings-change",
  defaults: { bindings: {} },
  sanitize: (value) => ({
    bindings: Object.fromEntries(
      Object.entries(asSettingsRecord(asSettingsRecord(value).bindings))
        .filter((entry): entry is [string, string] => typeof entry[1] === "string"),
    ),
  }),
});
