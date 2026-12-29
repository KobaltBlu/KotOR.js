import { notifyError } from "@apps/forge/messages/ForgeMessages";
import React from "react";
import { SectionContainer } from "@apps/forge/components/SectionContainer";
import * as KotOR from "@apps/forge/KotOR";
import type { TabModelViewerState } from "@apps/forge/states/tabs";
import { PropRow, TripleProp } from "./ModelFields";

export interface GeometrySectionProps {
  tab: TabModelViewerState;
  modelNode: KotOR.OdysseyModelNodeMesh;
  editable: boolean;
}

let geometryEdits = 0;

/** Changes to a mesh's vertices and faces. Each works out the face data, bounds and any AABB tree again. */
export const GeometrySection: React.FC<GeometrySectionProps> = ({ tab, modelNode, editable }) => {
  const mesh = modelNode;
  if (!editable || !KotOR.hasGeometry(mesh)) return null;
  const skin = !!(mesh.nodeType & KotOR.OdysseyModelNodeType.Skin);
  const aabb = !!(mesh.nodeType & KotOR.OdysseyModelNodeType.AABB);

  const run = (label: string, edit: () => void) => {
    // Each press is its own undo step.
    const error = tab.editModel(`geometry:${++geometryEdits}`, label, edit, 'model');
    if (error) notifyError(error);
  };
  const button = (label: string, title: string, edit: () => void, disabled = false) => (
    <button className="forge-btn forge-btn--sm" title={title} disabled={disabled} onClick={() => run(label, edit)}>{label}</button>
  );

  return (
    <SectionContainer name="Geometry">
      <PropRow label="Faces">
        <div className="button-group">
          {button('Flip Faces', 'Turn every face the other way, with its normals', () => KotOR.flipFaces(mesh))}
          {button('Recalculate Normals', 'Work out each vertex normal again from the faces around it, smoothing by smoothing group', () => KotOR.recalculateNormals(mesh))}
        </div>
      </PropRow>
      <PropRow label="Pivot">
        <div className="button-group">
          {button('Center Pivot', skin
            ? "A skin's vertices are placed by its bones, so its pivot can't move"
            : "Move the node's origin to the centre of its mesh, without moving the mesh or its children", () => { KotOR.centerMeshPivot(mesh, tab.odysseyModel); }, skin)}
        </div>
      </PropRow>
      {skin ? null : (
        <TripleProp
          label="Scale By"
          value={[1, 1, 1]}
          editable
          onCommit={([x, y, z]) => { if (x !== 1 || y !== 1 || z !== 1) run('Scale mesh', () => KotOR.scaleMesh(mesh, { x, y, z }, tab.odysseyModel)); }}
        />
      )}
      {aabb ? (
        <PropRow label="Walkmesh">
          <div className="button-group">
            {button('Rebuild AABB Tree', 'Build the face tree the game searches the walkmesh by again from its faces', () => KotOR.rebuildAabbTree(mesh as KotOR.OdysseyModelNodeAABB))}
          </div>
        </PropRow>
      ) : null}
    </SectionContainer>
  );
};
