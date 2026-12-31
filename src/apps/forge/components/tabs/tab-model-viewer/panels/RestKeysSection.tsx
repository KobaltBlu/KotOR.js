import React from "react";
import { SectionContainer } from "@apps/forge/components/SectionContainer";
import * as KotOR from "@apps/forge/KotOR";
import type { ModelEditor } from "./ModelEditor";
import { NumberProp, TripleProp } from "./ModelFields";

export interface RestKeysSectionProps {
  tab: ModelEditor;
  modelNode: KotOR.OdysseyModelNode;
  editable: boolean;
  name?: string;
  /** Which values to show. All of them without it. */
  has?: (type: number) => boolean;
}

const COLOR_KEYS = /color/i;

/**
 * The values a node keeps as one-row keys rather than in its header: a
 * light's colour and radius, an emitter's birth rate and sizes, a mesh's
 * alpha and self-illumination.
 */
export const RestKeysSection: React.FC<RestKeysSectionProps> = ({ tab, modelNode, editable, name = "Values", has }) => {
  const keys = KotOR.restKeys(modelNode).filter(({ type }) => has?.(type) ?? true);
  if (!keys.length) return null;
  const set = (key: KotOR.RestKey, values: number[]) =>
    tab.editModel(`restKey:${key.type}:${modelNode.uuid}`, `Set ${key.label}`, () => KotOR.setRestKey(modelNode, key.type, values), 'look', modelNode);
  return (
    <SectionContainer name={name}>
      {keys.map((key) => key.values.length >= 3 ? (
        <TripleProp
          key={key.type}
          label={key.label}
          color={COLOR_KEYS.test(key.label)}
          value={[key.values[0], key.values[1], key.values[2]]}
          editable={editable}
          onCommit={(values) => set(key, values)}
        />
      ) : (
        <NumberProp key={key.type} label={key.label} value={key.values[0]} editable={editable} onCommit={(v) => set(key, [v])} />
      ))}
    </SectionContainer>
  );
};
