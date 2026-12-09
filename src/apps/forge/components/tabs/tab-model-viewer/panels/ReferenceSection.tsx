import React from "react";
import { SectionContainer } from "@apps/forge/components/SectionContainer";
import * as KotOR from "@apps/forge/KotOR";
import type { TabModelViewerState } from "@apps/forge/states/tabs";
import { CheckProp, TextProp } from "./ModelFields";

export interface ReferenceSectionProps {
  tab: TabModelViewerState;
  modelNode: KotOR.OdysseyModelNodeReference;
  editable: boolean;
}

/** The model a reference node draws in its place. */
export const ReferenceSection: React.FC<ReferenceSectionProps> = ({ tab, modelNode, editable }) => {
  const ref = modelNode;
  return (
    <SectionContainer name="Reference">
      <TextProp
        label="Model"
        value={ref.modelName ?? ''}
        editable={editable}
        browse="mdl"
        maxLength={16}
        onCommit={(name) => {
          const next = name.toLowerCase();
          if (next && !KotOR.isResRef(next)) return `"${name}" isn't a model name (up to 16 letters, digits or underscores).`;
          return tab.editModel(`refModel:${ref.uuid}`, 'Referenced model', () => { ref.modelName = next; }, 'model');
        }}
      />
      <CheckProp
        label="Reattachable"
        value={!!ref.reattachable}
        editable={editable}
        onChange={(on) => tab.editModel(`reattachable:${ref.uuid}`, 'Reattachable', () => { ref.reattachable = on ? 1 : 0; }, 'none')}
      />
    </SectionContainer>
  );
};
