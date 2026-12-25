import React from "react";
import { PropertyRow } from "@apps/forge/components/PropertyRow";
import { SectionContainer } from "@apps/forge/components/SectionContainer";
import { ForgeVector3Field } from "@apps/forge/components/ui";
import * as KotOR from "@apps/forge/KotOR";
import type { TabModelViewerState } from "@apps/forge/states/tabs";
import { PropRow, TextProp } from "./ModelFields";

export interface TransformSectionProps {
  tab: TabModelViewerState;
  modelNode: KotOR.OdysseyModelNode;
  editable: boolean;
}

const nodeTypeLabels: [number, string][] = [
  [KotOR.OdysseyModelNodeType.Skin, 'Skin'],
  [KotOR.OdysseyModelNodeType.Dangly, 'Dangly'],
  [KotOR.OdysseyModelNodeType.Saber, 'Saber'],
  [KotOR.OdysseyModelNodeType.AABB, 'AABB'],
  [KotOR.OdysseyModelNodeType.Mesh, 'Mesh'],
  [KotOR.OdysseyModelNodeType.Light, 'Light'],
  [KotOR.OdysseyModelNodeType.Emitter, 'Emitter'],
  [KotOR.OdysseyModelNodeType.Reference, 'Reference'],
  [KotOR.OdysseyModelNodeType.Camera, 'Camera'],
  [KotOR.OdysseyModelNodeType.Header, 'Header'],
];

function getNodeTypeLabel(nodeType: number): string {
  const labels: string[] = [];
  for (const [flag, name] of nodeTypeLabels) {
    if ((nodeType & flag) === flag) labels.push(name);
  }
  return labels.length ? labels.join(' | ') : 'Unknown';
}

const DEG = 180 / Math.PI;

const vec = (v: { x: number; y: number; z: number }, unit = '') =>
  <span className="property-editor-value">{[v.x, v.y, v.z].map((n) => n.toFixed(unit ? 2 : 4) + unit).join(', ')}</span>;

/** A rotation as X, Y and Z turns in degrees, applied in that order. */
export function quaternionToEulerDegrees(q: { x: number; y: number; z: number; w: number }): { x: number; y: number; z: number } {
  const { x, y, z, w } = q;
  const m11 = 1 - 2 * (y * y + z * z), m12 = 2 * (x * y - w * z), m13 = 2 * (x * z + w * y);
  const m22 = 1 - 2 * (x * x + z * z), m23 = 2 * (y * z - w * x);
  const m32 = 2 * (y * z + w * x), m33 = 1 - 2 * (x * x + y * y);
  const ey = Math.asin(Math.max(-1, Math.min(1, m13)));
  if (Math.abs(m13) < 0.9999999) {
    return { x: Math.atan2(-m23, m33) * DEG, y: ey * DEG, z: Math.atan2(-m12, m11) * DEG };
  }
  return { x: Math.atan2(m32, m22) * DEG, y: ey * DEG, z: 0 };
}

/** The rotation of X, Y and Z turns in degrees, applied in that order. */
export function eulerDegreesToQuaternion(e: { x: number; y: number; z: number }): { x: number; y: number; z: number; w: number } {
  const c1 = Math.cos(e.x / DEG / 2), c2 = Math.cos(e.y / DEG / 2), c3 = Math.cos(e.z / DEG / 2);
  const s1 = Math.sin(e.x / DEG / 2), s2 = Math.sin(e.y / DEG / 2), s3 = Math.sin(e.z / DEG / 2);
  return {
    x: s1 * c2 * c3 + c1 * s2 * s3,
    y: c1 * s2 * c3 - s1 * c2 * s3,
    z: c1 * c2 * s3 + s1 * s2 * c3,
    w: c1 * c2 * c3 - s1 * s2 * s3,
  };
}

/** The node's name and where it rests, relative to its parent. */
export const TransformSection: React.FC<TransformSectionProps> = ({ tab, modelNode, editable }) => {
  const position = modelNode.position;
  const rotation = quaternionToEulerDegrees(modelNode.quaternion);
  const setPosition = (axis: 'x' | 'y' | 'z', value: number) => {
    const next = { x: position.x, y: position.y, z: position.z, [axis]: value };
    tab.editModel(`rest-position:${modelNode.uuid}`, 'Move node', () => KotOR.setNodeRestPosition(modelNode, next), 'place', modelNode);
  };
  const setRotation = (axis: 'x' | 'y' | 'z', value: number) => {
    const next = eulerDegreesToQuaternion({ ...rotation, [axis]: value });
    tab.editModel(`rest-orientation:${modelNode.uuid}`, 'Rotate node', () => KotOR.setNodeRestOrientation(modelNode, next), 'place', modelNode);
  };

  return (
    <SectionContainer name="Node">
      <TextProp
        label="Name"
        value={modelNode.name}
        editable={editable}
        maxLength={32}
        onCommit={(name) => tab.renameNode(modelNode, name)}
      />
      <PropRow label="Type">{getNodeTypeLabel(modelNode.nodeType)}</PropRow>
      <PropertyRow title="Where the node rests, relative to its parent">
        <span className="property-editor-label">Position</span>
        {editable ? <ForgeVector3Field value={position} step={0.01} onCommit={setPosition} /> : vec(position)}
      </PropertyRow>
      <PropertyRow title="How the node rests, in degrees about X, Y then Z">
        <span className="property-editor-label">Rotation</span>
        {editable ? <ForgeVector3Field value={rotation} step={1} onCommit={setRotation} /> : vec(rotation, '°')}
      </PropertyRow>
      {!editable ? (
        <PropRow label="">This node comes from another model and can't be edited here.</PropRow>
      ) : null}
    </SectionContainer>
  );
};
