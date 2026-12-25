/**
 * Label, description, and control row for a settings pane.
 *
 * @file SettingRow.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { useFieldLabel } from "@apps/forge/helpers/useFieldLabel";
import React from "react";
import { settingMatchesQuery, useSettingsSearch } from "@apps/forge/settings/settingsRegistry";

export interface SettingRowProps {
  label: string;
  description?: string;
  keywords?: string[];
  children?: React.ReactNode;
}

export function SettingRow({ label, description, keywords = [], children }: SettingRowProps) {
  const query = useSettingsSearch();
  const { labelRef, fieldRef, labelId } = useFieldLabel();
  if (!settingMatchesQuery(query, label, description || "", ...keywords)) {
    return null;
  }

  return (
    <div className="forge-setting-row" role="group" aria-labelledby={labelId}>
      <div className="forge-setting-row__copy">
        <label ref={labelRef} id={labelId} className="forge-setting-row__label">{label}</label>
        {description ? (
          <div className="forge-setting-row__description">{description}</div>
        ) : null}
      </div>
      <div ref={fieldRef} className="forge-setting-row__control">
        {children}
      </div>
    </div>
  );
}
