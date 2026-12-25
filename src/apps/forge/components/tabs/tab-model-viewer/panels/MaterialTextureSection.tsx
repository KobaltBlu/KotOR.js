import React from "react";
import { PropertyRow } from "@apps/forge/components/PropertyRow";
import { SectionContainer } from "@apps/forge/components/SectionContainer";
import { TextureCanvas } from "@apps/forge/components/texture-canvas/TextureCanvas";
import * as KotOR from "@apps/forge/KotOR";
import type { TabModelViewerState } from "@apps/forge/states/tabs";
import { PropRow, TextProp } from "./ModelFields";

export interface MaterialTextureSectionProps {
  modelNode: KotOR.OdysseyModelNodeMesh;
  tab: TabModelViewerState;
  editable: boolean;
}

/** Defines the material is drawn with (feature switches), beside its shader. */
function getShaderDefines(material: KotOR.Gpu.Material): string[] {
  return Object.entries(material.defines).filter(([, value]) => value !== false).map(([name]) => name);
}

/** The material the viewport draws this node's mesh with, once built. */
function getMaterial(tab: TabModelViewerState, modelNode: KotOR.OdysseyModelNodeMesh): KotOR.Gpu.Material | undefined {
  return tab.ui3DRenderer?.gpuView?.materialOf(tab.model, modelNode) ?? undefined;
}

function colorHex(c: { r: number; g: number; b: number }): string {
  const to255 = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
  return `#${to255(c.r).toString(16).padStart(2, '0')}${to255(c.g).toString(16).padStart(2, '0')}${to255(c.b).toString(16).padStart(2, '0')}`;
}

export const MaterialTextureSection: React.FC<MaterialTextureSectionProps> = ({ modelNode, tab, editable }) => {
  /** Draw the mesh with another texture; returns why a name was refused. */
  const setTexture = (key: 'textureMap1' | 'textureMap2', label: string, name: string): string | undefined => {
    const next = name.toLowerCase();
    if (next && !KotOR.isResRef(next)) return `"${name}" isn't a texture name (up to 16 letters, digits or underscores).`;
    return tab.editModel(`${key}:${modelNode.uuid}`, label, () => { modelNode[key] = next; }, 'look', modelNode);
  };
  const material = getMaterial(tab, modelNode);

  const tex1 = modelNode.textureMap1 || '';
  const tex2 = modelNode.textureMap2 || '';
  const tex3 = modelNode.textureMap3 || '';
  const tex4 = modelNode.textureMap4 || '';

  const defines = material ? getShaderDefines(material) : [];

  const params = material?.params;
  const selfIllum = params && (params[3] || params[4] || params[5]) ? { r: params[3], g: params[4], b: params[5] } : undefined;
  const diffuseColor = material ? material.color : undefined;
  const opacity = material ? material.opacity : undefined;

  return (
    <SectionContainer name="Material / Textures">
      <TextProp
        label="Diffuse"
        value={tex1}
        editable={editable}
        browse="texture"
        maxLength={16}
        onCommit={(name) => setTexture('textureMap1', 'Diffuse texture', name)}
      />
      {tex1 ? <div className="mvp-texture-preview"><TextureCanvas texture={tex1} width={128} height={128} /></div> : null}
      {modelNode.hasLightmap || tex2 ? (
        <TextProp
          label="Lightmap"
          value={tex2}
          editable={editable}
          browse="texture"
          maxLength={16}
          onCommit={(name) => setTexture('textureMap2', 'Lightmap', name)}
        />
      ) : null}
      {tex3 && <PropRow label="Texture 3">{tex3}</PropRow>}
      {tex4 && <PropRow label="Texture 4">{tex4}</PropRow>}

      {selfIllum && (
        <PropertyRow>
          <span className="property-editor-label">Self Illum</span>
          <span className="property-editor-value">
            <span className="mvp-color-swatch" style={{ backgroundColor: colorHex(selfIllum) }} />
            {colorHex(selfIllum)}
          </span>
        </PropertyRow>
      )}
      {diffuseColor && (
        <PropertyRow>
          <span className="property-editor-label">Diffuse Color</span>
          <span className="property-editor-value">
            <span className="mvp-color-swatch" style={{ backgroundColor: colorHex(diffuseColor) }} />
            {colorHex(diffuseColor)}
          </span>
        </PropertyRow>
      )}
      {opacity !== undefined && (
        <PropertyRow>
          <span className="property-editor-label">Opacity</span>
          <span className="property-editor-value">{Number(opacity).toFixed(2)}</span>
        </PropertyRow>
      )}
      {defines.length > 0 && (
        <PropertyRow>
          <span className="property-editor-label">Defines</span>
          <span className="property-editor-value mvp-defines">{[material?.shader, ...defines].filter(Boolean).join(', ')}</span>
        </PropertyRow>
      )}
    </SectionContainer>
  );
};
