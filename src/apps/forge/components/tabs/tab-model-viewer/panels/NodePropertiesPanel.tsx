import React from "react";
import * as KotOR from "@apps/forge/KotOR";
import { TabModelViewerState } from "@apps/forge/states/tabs";
import { TransformSection } from "./TransformSection";
import { MeshSection } from "./MeshSection";
import { GeometrySection } from "./GeometrySection";
import { MaterialTextureSection } from "./MaterialTextureSection";
import { LightSection } from "./LightSection";
import { EmitterSection } from "./EmitterSection";
import { SkinSection } from "./SkinSection";
import { DanglySection } from "./DanglySection";
import { ReferenceSection } from "./ReferenceSection";
import { RestKeysSection } from "./RestKeysSection";
import { AnimationControllersSection } from "./AnimationControllersSection";

export interface NodePropertiesPanelProps {
  node: KotOR.GpuOdysseyNode;
  modelNode: KotOR.OdysseyModelNode;
  tab: TabModelViewerState;
}

const is = (nodeType: number, flag: number) => (nodeType & flag) === flag;

export const NodePropertiesPanel: React.FC<NodePropertiesPanelProps> = ({ modelNode, tab }) => {
  const nodeType = modelNode.nodeType;
  // Only the model's own nodes are edited here, not a supermodel's, head's or attachment's.
  const editable = tab.isOwnNode(modelNode);

  return (
    <div className="mvp-node-properties">
      <TransformSection tab={tab} modelNode={modelNode} editable={editable} />

      {is(nodeType, KotOR.OdysseyModelNodeType.Mesh) && (
        <MeshSection tab={tab} modelNode={modelNode as KotOR.OdysseyModelNodeMesh} editable={editable} />
      )}

      {is(nodeType, KotOR.OdysseyModelNodeType.Mesh) && !is(nodeType, KotOR.OdysseyModelNodeType.Saber) && (
        <GeometrySection tab={tab} modelNode={modelNode as KotOR.OdysseyModelNodeMesh} editable={editable} />
      )}

      {is(nodeType, KotOR.OdysseyModelNodeType.Mesh) && (
        <MaterialTextureSection tab={tab} modelNode={modelNode as KotOR.OdysseyModelNodeMesh} editable={editable} />
      )}

      {is(nodeType, KotOR.OdysseyModelNodeType.Light) && (
        <LightSection tab={tab} modelNode={modelNode as KotOR.OdysseyModelNodeLight} editable={editable} />
      )}

      {is(nodeType, KotOR.OdysseyModelNodeType.Emitter) && (
        <EmitterSection tab={tab} modelNode={modelNode as KotOR.OdysseyModelNodeEmitter} editable={editable} />
      )}

      {is(nodeType, KotOR.OdysseyModelNodeType.Reference) && (
        <ReferenceSection tab={tab} modelNode={modelNode as KotOR.OdysseyModelNodeReference} editable={editable} />
      )}

      {is(nodeType, KotOR.OdysseyModelNodeType.Skin) && (
        <SkinSection modelNode={modelNode as KotOR.OdysseyModelNodeSkin} />
      )}

      {is(nodeType, KotOR.OdysseyModelNodeType.Dangly) && (
        <DanglySection tab={tab} modelNode={modelNode as KotOR.OdysseyModelNodeDangly} editable={editable} />
      )}

      <RestKeysSection tab={tab} modelNode={modelNode} editable={editable} />

      <AnimationControllersSection
        modelNode={modelNode}
        currentAnimation={tab.currentAnimation}
      />
    </div>
  );
};
