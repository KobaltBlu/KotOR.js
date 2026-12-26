/**
 * GUI editor settings.
 *
 * @file GUISettingsPage.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React from "react";
import { SettingRow } from "@apps/forge/settings/SettingRow";
import { SettingNumberField } from "@apps/forge/settings/SettingFields";
import { registerSettingsPage } from "@apps/forge/settings/settingsRegistry";
import { useForgeSettings } from "@apps/forge/settings/useForgeSettings";
import { forgeGuiSettings } from "@apps/forge/settings/forgeEditorsSettings";

export function GUISettingsPage() {
  const [settings, setSettings] = useForgeSettings(forgeGuiSettings);

  return (
    <div className="forge-settings-page">
      <h3 className="forge-settings-page__title">GUI</h3>
      <p className="forge-settings-page__lead">
        Ctrl+wheel zoom limits for the GUI editor canvas.
      </p>
      <SettingRow
        label="Zoom step"
        description="Scale change per Ctrl+wheel tick."
        keywords={["gui", "zoom", "step"]}
      >
        <SettingNumberField
          min={0.05}
          max={2}
          step={0.05}
          value={settings.zoomStep}
          onCommit={(zoomStep) => setSettings({ zoomStep })}
          aria-label="GUI zoom step"
        />
      </SettingRow>
      <SettingRow
        label="Minimum zoom"
        description="Smallest canvas scale allowed."
        keywords={["gui", "zoom", "min"]}
      >
        <SettingNumberField
          min={0.05}
          max={4}
          step={0.05}
          value={settings.zoomMin}
          onCommit={(zoomMin) => setSettings({ zoomMin })}
          aria-label="GUI minimum zoom"
        />
      </SettingRow>
      <SettingRow
        label="Maximum zoom"
        description="Largest canvas scale allowed."
        keywords={["gui", "zoom", "max"]}
      >
        <SettingNumberField
          min={0.5}
          max={16}
          step={0.25}
          value={settings.zoomMax}
          onCommit={(zoomMax) => setSettings({ zoomMax })}
          aria-label="GUI maximum zoom"
        />
      </SettingRow>
    </div>
  );
}

registerSettingsPage({
  id: "gui",
  label: "GUI",
  group: "editors",
  icon: "fa-solid fa-window-restore",
  keywords: ["gui", "menu", "zoom", "canvas"],
  render: () => React.createElement(GUISettingsPage),
});
