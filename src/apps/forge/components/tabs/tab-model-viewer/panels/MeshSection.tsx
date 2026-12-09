import React from "react";
import { SectionContainer } from "@apps/forge/components/SectionContainer";
import * as KotOR from "@apps/forge/KotOR";
import type { TabModelViewerState } from "@apps/forge/states/tabs";
import { CheckProp, NumberProp, PropRow, TripleProp } from "./ModelFields";

export interface MeshSectionProps {
  tab: TabModelViewerState;
  modelNode: KotOR.OdysseyModelNodeMesh;
  editable: boolean;
}

/** A mesh's geometry counts, colours and the switches it's drawn with. */
export const MeshSection: React.FC<MeshSectionProps> = ({ tab, modelNode, editable }) => {
  const mesh = modelNode;
  const vertCount = mesh.verticesCount ?? (mesh.vertices?.length ?? 0) / 3;
  const faceCount = mesh.faces?.length ?? 0;
  const bb = mesh.boundingBox;
  const bbStr = bb
    ? `${(bb.max.x - bb.min.x).toFixed(2)} × ${(bb.max.y - bb.min.y).toFixed(2)} × ${(bb.max.z - bb.min.z).toFixed(2)}`
    : '—';
  const tsl = KotOR.ApplicationProfile.GameKey === KotOR.GameEngineType.TSL;

  /** Change one of the mesh's fields and draw it again. */
  const set = (field: string, label: string, change: () => void) =>
    tab.editModel(`${field}:${mesh.uuid}`, label, change, 'look', mesh);
  const flag = (label: string, key: 'flagRender' | 'flagShadow' | 'beaming' | 'backgroundGeometry' | 'rotateTexture', title?: string) => (
    <CheckProp
      label={label}
      title={title}
      value={!!mesh[key]}
      editable={editable}
      onChange={(on) => set(key, label, () => { mesh[key] = on; })}
    />
  );
  const color = (label: string, key: 'diffuse' | 'ambient') => mesh[key] ? (
    <TripleProp
      label={label}
      color
      value={[mesh[key].r, mesh[key].g, mesh[key].b]}
      editable={editable}
      onCommit={([r, g, b]) => set(key, label, () => { mesh[key].r = r; mesh[key].g = g; mesh[key].b = b; })}
    />
  ) : null;
  const uv = (label: string, key: 'fUVDirectionX' | 'fUVDirectionY' | 'fUVJitter' | 'fUVJitterSpeed') => (
    <NumberProp label={label} value={mesh[key] ?? 0} editable={editable} onCommit={(v) => set(key, label, () => { mesh[key] = v; })} />
  );

  return (
    <SectionContainer name="Mesh">
      <PropRow label="Vertices">{vertCount}</PropRow>
      <PropRow label="Faces">{faceCount}</PropRow>
      <PropRow label="UV Channels">{mesh.textureCount ?? 0}</PropRow>
      <PropRow label="Bounding Box">{bbStr}</PropRow>
      {color('Diffuse', 'diffuse')}
      {color('Ambient', 'ambient')}
      <NumberProp
        label="Transparency"
        title="Transparency hint: the order transparent meshes draw in (0 is opaque)"
        integer
        value={mesh.transparencyHint ? (mesh.transparencyHintValue || 1) : 0}
        editable={editable}
        onCommit={(v) => set('transparencyHint', 'Transparency', () => {
          mesh.transparencyHintValue = Math.max(0, v);
          mesh.transparencyHint = v > 0;
        })}
      />
      {flag('Render', 'flagRender')}
      {flag('Shadow', 'flagShadow', 'Casts a shadow')}
      {flag('Beaming', 'beaming')}
      {flag('Background Geo', 'backgroundGeometry')}
      {flag('Rotate Texture', 'rotateTexture')}
      <PropRow label="Lightmap">{mesh.hasLightmap ? 'Yes' : 'No'}</PropRow>
      <CheckProp
        label="Animate UV"
        value={!!mesh.nAnimateUV}
        editable={editable}
        onChange={(on) => set('nAnimateUV', 'Animate UV', () => { mesh.nAnimateUV = on; })}
      />
      {mesh.nAnimateUV ? (
        <>
          {uv('UV Dir X', 'fUVDirectionX')}
          {uv('UV Dir Y', 'fUVDirectionY')}
          {uv('UV Jitter', 'fUVJitter')}
          {uv('UV Jitter Speed', 'fUVJitterSpeed')}
        </>
      ) : null}
      {tsl ? (
        <>
          <CheckProp
            label="Dirt"
            value={!!mesh.dirtEnabled}
            editable={editable}
            onChange={(on) => set('dirtEnabled', 'Dirt', () => { mesh.dirtEnabled = on ? 1 : 0; })}
          />
          {mesh.dirtEnabled ? (
            <>
              <NumberProp label="Dirt Texture" integer value={mesh.dirtTexture} editable={editable} onCommit={(v) => set('dirtTexture', 'Dirt texture', () => { mesh.dirtTexture = v; })} />
              <NumberProp label="Dirt Coords" integer value={mesh.dirtCoordSpace} editable={editable} onCommit={(v) => set('dirtCoordSpace', 'Dirt coordinates', () => { mesh.dirtCoordSpace = v; })} />
            </>
          ) : null}
          <CheckProp
            label="Hide in Holograms"
            value={!!mesh.hideInHolograms}
            editable={editable}
            onChange={(on) => set('hideInHolograms', 'Hide in holograms', () => { mesh.hideInHolograms = on ? 1 : 0; })}
          />
        </>
      ) : null}
    </SectionContainer>
  );
};
