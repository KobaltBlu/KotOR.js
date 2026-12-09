import React from "react";
import { SectionContainer } from "@apps/forge/components/SectionContainer";
import * as KotOR from "@apps/forge/KotOR";
import type { TabModelViewerState } from "@apps/forge/states/tabs";
import { CheckProp, NumberProp, PropRow, SelectProp, TextProp } from "./ModelFields";

export interface ModelSectionProps {
  tab: TabModelViewerState;
}

const CLASSIFICATIONS: [number, string][] = [
  [KotOR.OdysseyModelClass.OTHER, 'Other'],
  [KotOR.OdysseyModelClass.EFFECT, 'Effect'],
  [KotOR.OdysseyModelClass.TILE, 'Tile'],
  [KotOR.OdysseyModelClass.CREATURE, 'Character'],
  [KotOR.OdysseyModelClass.DOOR, 'Door'],
  [KotOR.OdysseyModelClass.LIGHTSABER, 'Lightsaber'],
  [KotOR.OdysseyModelClass.PLACEABLE, 'Placeable'],
  [KotOR.OdysseyModelClass.FLYER, 'Flyer'],
];

/** The model as a whole: its name, the model it takes animations from, and what kind of model it is. */
export const ModelSection: React.FC<ModelSectionProps> = ({ tab }) => {
  const model = tab.odysseyModel;
  if (!model?.modelHeader) return null;
  const header = model.modelHeader;
  const superModel = String(header.superModelName ?? '');
  const set = (field: string, label: string, change: () => void, redraw: 'model' | 'none' = 'none') =>
    tab.editModel(`model:${field}`, label, change, redraw);

  return (
    <SectionContainer name="Model" collapsible>
      <PropRow label="Name" title="The model takes the name of the file it's saved as">{KotOR.modelName(model)}</PropRow>
      <TextProp
        label="Supermodel"
        title="The model this one takes the animations it lacks from"
        value={superModel.toLowerCase() === 'null' ? '' : superModel}
        editable
        browse="mdl"
        maxLength={16}
        onCommit={(name) => {
          const next = name.toLowerCase();
          if (next && !KotOR.isResRef(next)) return `"${name}" isn't a model name (up to 16 letters, digits or underscores).`;
          if (next && next === KotOR.modelName(model)) return "A model can't be its own supermodel.";
          return set('superModelName', 'Supermodel', () => { header.superModelName = next || 'NULL'; }, 'model');
        }}
      />
      <SelectProp
        label="Classification"
        value={header.classification ?? 0}
        editable
        options={CLASSIFICATIONS}
        onChange={(v) => set('classification', 'Classification', () => { header.classification = v; })}
      />
      <NumberProp
        label="Animation Scale"
        value={header.scale ?? 1}
        editable
        onCommit={(v) => set('scale', 'Animation scale', () => { header.scale = v; })}
      />
      <CheckProp
        label="Fog"
        title="Fog in the area draws over the model"
        value={!!header.fogged}
        editable
        onChange={(on) => set('fogged', 'Fog', () => { header.fogged = on; })}
      />
    </SectionContainer>
  );
};
