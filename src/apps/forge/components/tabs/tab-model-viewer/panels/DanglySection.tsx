import React from "react";
import { SectionContainer } from "@apps/forge/components/SectionContainer";
import * as KotOR from "@apps/forge/KotOR";
import type { TabModelViewerState } from "@apps/forge/states/tabs";
import { NumberProp, PropRow } from "./ModelFields";

export interface DanglySectionProps {
  tab: TabModelViewerState;
  modelNode: KotOR.OdysseyModelNodeDangly;
  editable: boolean;
}

/** How a dangly mesh sways. */
export const DanglySection: React.FC<DanglySectionProps> = ({ tab, modelNode, editable }) => {
  const dangly = modelNode;
  const field = (label: string, key: 'danglyDisplacement' | 'danglyTightness' | 'danglyPeriod') => (
    <NumberProp
      label={label}
      value={dangly[key] ?? 0}
      editable={editable}
      onCommit={(v) => tab.editModel(`${key}:${dangly.uuid}`, label, () => { dangly[key] = v; }, 'look', dangly)}
    />
  );
  return (
    <SectionContainer name="Dangly">
      {field('Displacement', 'danglyDisplacement')}
      {field('Tightness', 'danglyTightness')}
      {field('Period', 'danglyPeriod')}
      <PropRow label="Constraints">{dangly.constraints?.length ?? 0}</PropRow>
    </SectionContainer>
  );
};
