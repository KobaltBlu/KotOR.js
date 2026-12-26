/**
 * Dialogue editor settings.
 *
 * @file DLGSettingsPage.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React from "react";
import { ForgeSelect } from "@apps/forge/components/ui";
import { SettingRow } from "@apps/forge/settings/SettingRow";
import { registerSettingsPage } from "@apps/forge/settings/settingsRegistry";
import { useForgeSettings } from "@apps/forge/settings/useForgeSettings";
import { forgeDlgSettings, type DLGGraphLayout, type DLGViewMode } from "@apps/forge/settings/forgeEditorsSettings";

export function DLGSettingsPage() {
  const [settings, setSettings] = useForgeSettings(forgeDlgSettings);

  return (
    <div className="forge-settings-page">
      <h3 className="forge-settings-page__title">Dialogue</h3>
      <p className="forge-settings-page__lead">
        How the next conversation opens: the way the last one was left, or as set here.
      </p>
      <SettingRow
        label="View"
        description="The graph, the tree or the list of all lines."
        keywords={["dlg", "graph", "tree", "catalog", "conversation"]}
      >
        <ForgeSelect
          value={settings.viewMode}
          onChange={(e) => setSettings({ viewMode: e.target.value as DLGViewMode })}
          aria-label="View"
        >
          <option value="graph">Graph</option>
          <option value="tree">Tree</option>
          <option value="catalog">Catalog</option>
        </ForgeSelect>
      </SettingRow>
      <SettingRow
        label="Graph layout"
        description="Links from left to right, or from top to bottom."
        keywords={["dlg", "graph", "layout", "conversation"]}
      >
        <ForgeSelect
          value={settings.graphLayout}
          onChange={(e) => setSettings({ graphLayout: e.target.value as DLGGraphLayout })}
          aria-label="Graph layout"
        >
          <option value="vertical">Vertical</option>
          <option value="horizontal">Horizontal</option>
        </ForgeSelect>
      </SettingRow>
    </div>
  );
}

registerSettingsPage({
  id: "dlg",
  label: "Dialogue",
  group: "editors",
  icon: "fa-solid fa-comments",
  keywords: ["dlg", "dialogue", "conversation", "graph"],
  render: () => React.createElement(DLGSettingsPage),
});
