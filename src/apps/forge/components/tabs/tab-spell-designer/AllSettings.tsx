import React, { useId, useState } from "react";
import { PropRow } from "@apps/forge/components/tabs/tab-model-viewer/panels/ModelFields";
import { EmitterSection } from "@apps/forge/components/tabs/tab-model-viewer/panels/EmitterSection";
import { LightSection } from "@apps/forge/components/tabs/tab-model-viewer/panels/LightSection";
import { MeshSection } from "@apps/forge/components/tabs/tab-model-viewer/panels/MeshSection";
import { RestKeysSection } from "@apps/forge/components/tabs/tab-model-viewer/panels/RestKeysSection";
import { TransformSection } from "@apps/forge/components/tabs/tab-model-viewer/panels/TransformSection";
import { ChangeList } from "@apps/forge/components/tabs/tab-spell-designer/ValueField";
import { SectionContainer } from "@apps/forge/components/SectionContainer";
import { ForgeButton } from "@apps/forge/components/ui";
import * as KotOR from "@apps/forge/KotOR";
import { startChanging } from "@apps/forge/spell-designer/curves";
import { changingValues, missingValues, setRestValue, valueGroups, type EffectPart } from "@apps/forge/spell-designer/parts";
import type { TabSpellDesignerState } from "@apps/forge/states/tabs/TabSpellDesignerState";

const { OdysseyModelNodeType: Nodes } = KotOR;

/** Everything the file has of a part, under the names the file has for it. */
export function AllSettings({ tab, part: { node } }: { tab: TabSpellDesignerState; part: EffectPart }) {
  const id = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [wanted, setWanted] = useState("");
  const [toChange, setToChange] = useState("");
  const missing = missingValues(node);
  const changing = changingValues(tab.odysseyModel, node);
  // What nobody changes yet. A turn has no graph.
  const steady = KotOR.trackTypesFor(node.nodeType).filter(({ type }) => type !== KotOR.OdysseyModelControllerType.Orientation && !changing.some((each) => each.type === type));
  const change = steady.find(({ type }) => String(type) === toChange) ?? steady[0];
  const { animation } = tab;
  const add = missing.find(({ type }) => String(type) === wanted) ?? missing[0];
  return (
    <details className="all-settings" onToggle={(e) => { if (e.target === e.currentTarget) setIsOpen(e.currentTarget.open); }}>
      <summary>All Settings</summary>
      {isOpen && (
        <>
          <TransformSection tab={tab} modelNode={node} editable />
          {!!(node.nodeType & Nodes.Emitter) && <EmitterSection tab={tab} modelNode={node as KotOR.OdysseyModelNodeEmitter} editable />}
          {!!(node.nodeType & Nodes.Mesh) && <MeshSection tab={tab} modelNode={node as KotOR.OdysseyModelNodeMesh} editable />}
          {!!(node.nodeType & Nodes.Light) && <LightSection tab={tab} modelNode={node as KotOR.OdysseyModelNodeLight} editable />}
          {valueGroups(node).map(({ name, types }) => <RestKeysSection key={name} tab={tab} modelNode={node} editable name={name} has={(type) => types.has(type)} />)}
          {add && (
            <SectionContainer name="Add a Value">
              <PropRow label="Value">
                <span className="part-value">
                  <select id={`${id}-add`} className="input" value={add.type} onChange={(e) => setWanted(e.target.value)}>
                    {missing.map(({ type, label }) => <option key={type} value={type}>{label}</option>)}
                  </select>
                  <ForgeButton
                    size="sm" title="It begins as 0"
                    onClick={() => tab.editModel(`add:${add.type}:${node.uuid}`, `Add ${add.label}`, () => setRestValue(node, add.type, Array<number>(KotOR.keyValueCount(add.type, node.nodeType)).fill(0)), "look", node)}
                  >
                    Add
                  </ForgeButton>
                </span>
              </PropRow>
            </SectionContainer>
          )}
          {animation && change && (
            <SectionContainer name="Changes as It Plays">
              <PropRow label="Value">
                <span className="part-value">
                  <select className="input" aria-label="Value to change over time" value={change.type} onChange={(e) => setToChange(e.target.value)}>
                    {steady.map(({ type, label }) => <option key={type} value={type}>{label}</option>)}
                  </select>
                  <ForgeButton
                    size="sm" title="It begins as it is now, with a graph to change it by"
                    onClick={() => tab.drop(`${change.label} of ${node.name} over time`, () => startChanging(tab.odysseyModel, animation, node, change.type, Array<number>(KotOR.keyValueCount(change.type, node.nodeType)).fill(0)), node)}
                  >
                    Change over Time
                  </ForgeButton>
                </span>
              </PropRow>
              {changing.map(({ type, label }) => (
                <ChangeList key={type} tab={tab} node={node} type={type} label={label} step={0.01} isColor={/color/i.test(label) && KotOR.keyValueCount(type, node.nodeType) === 3} />
              ))}
            </SectionContainer>
          )}
        </>
      )}
    </details>
  );
}
