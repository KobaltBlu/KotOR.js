import { Color } from "@math";
import type { GUIChromeState } from "@engine/gui/GUIDrawState";
import type { GUIChromeMapSlot, IGUIControlChrome } from "@engine/interface/gui/IGUIControlChrome";
import { GUIMaterial, type IUniformMaterial } from "@engine/gui/GUIMaterial";
import { TextureLoader } from "@engine/loaders";
import { asGuiSize } from "@engine/gui/GUICoord";
import { OdysseyTexture, isOdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { GUIMesh } from "@engine/gui/GUINode";
export {
  GUI_CHROME_REGION_CORNER,
  GUI_CHROME_REGION_EDGE,
  GUI_CHROME_REGION_FILL,
  fillChromeQuad,
  chromeFrameRings,
  chromeWorldQuadCorners,
  chromeWorldQuadsFromRings,
} from "@engine/gui/chromeGeometry";
export type { ChromeWorldQuad } from "@engine/gui/chromeGeometry";

/** Shader hoverMode: swap border↔highlight samples. */
export const GUI_HOVER_MODE_SWAP = 0;
/** Shader hoverMode: alpha-over highlight on top of border (Pazaak cards). */
export const GUI_HOVER_MODE_OVERLAY = 1;

/**
 * Frame thickness for a single chrome mesh when border and highlight dims differ.
 * Empty idle border + thicker highlight (K1 saveload buttons) → use highlight dim.
 * Sizes go through {@link asGuiSize} (0.4 → 1) so thin frames are not discarded.
 */
export function chromeFrameDimension(
  borderDim: number,
  highlightDim: number,
  hasBorderFrame: boolean,
  hasHighlightFrame: boolean,
): number {
  const b = asGuiSize(borderDim);
  const h = asGuiSize(highlightDim);
  if(!hasBorderFrame && hasHighlightFrame){
    return h;
  }
  if(!hasHighlightFrame){
    return b;
  }
  return Math.max(b, h);
}

/**
 *.
 * When DIMENSION is non-zero, return it; otherwise fall back to edge (then corner)
 * texture height so LabelHilight / boxline frames still size correctly.
 */
export function odysseyBorderDim(
  dimension: number,
  edgeTextureSize: number = 0,
  cornerTextureSize: number = 0,
): number {
  const dim = asGuiSize(dimension);
  if(dim > 0){
    return dim;
  }
  const edge = asGuiSize(edgeTextureSize);
  if(edge > 0){
    return edge;
  }
  return asGuiSize(cornerTextureSize);
}

/** GUI pixel size from a loaded chrome edge/corner map (image GetHeight). */
export function chromeTextureGuiSize(texture: OdysseyTexture | null | undefined): number {
  if(!isOdysseyTexture(texture)){
    return 0;
  }
  const img: any = texture.image;
  if(img && typeof img.height === 'number' && img.height > 0){
    return asGuiSize(img.height);
  }
  const header = (texture as any).header;
  if(header && typeof header.height === 'number' && header.height > 0){
    return asGuiSize(header.height);
  }
  return 0;
}

/** Width and height of a picture, for an animated one those of the whole sheet; undefined when not known. */
export function fillTileSize(texture: OdysseyTexture | null | undefined): { width: number; height: number } | undefined {
  if(!isOdysseyTexture(texture)) return undefined;
  const source = [(texture as any).header, texture.image].find((s: any) => s?.width > 0 && s?.height > 0);
  return source ? { width: source.width | 0, height: source.height | 0 } : undefined;
}

const HAS_UNIFORM: Record<GUIChromeMapSlot, string> = {
  edgeMap: 'hasEdgeMap',
  cornerMap: 'hasCornerMap',
  fillMap: 'hasFillMap',
  highlightEdgeMap: 'hasHighlightEdgeMap',
  highlightCornerMap: 'hasHighlightCornerMap',
  highlightFillMap: 'hasHighlightFillMap',
};

/** A GUI mesh node carrying the GUI material the renderer reads. */
export function createGuiMesh(material: GUIMaterial): GUIMesh<GUIMaterial> {
  return new GUIMesh(material);
}

/** Create a chrome material: border and highlight tints, everything else at its default. */
export function createGuiChromeMaterial(
  borderColor: Color,
  highlightColor: Color,
): GUIMaterial {
  const material = new GUIMaterial();
  material.name = 'GUIChrome';
  material.defines.GUI_CHROME = '';
  material.uniforms.diffuse.value = borderColor.clone();
  material.uniforms.highlightDiffuse.value = highlightColor.clone();
  material.uniforms.fillDiffuse.value = new Color(1, 1, 1);
  material.uniforms.opacity.value = 1;
  material.uniforms.edgeOpacity.value = 1;
  material.uniforms.fillOpacity.value = 1;
  material.uniforms.hovered.value = 0;
  material.uniforms.hoverMode.value = 0;
  material.uniforms.enableFrame.value = 1;
  material.uniforms.enableFill.value = 1;
  material.uniforms.fillFlipY.value = 0;
  return material;
}

export function createGuiChrome(): IGUIControlChrome {
  const material = createGuiChromeMaterial(
    new Color(1, 1, 1),
    new Color(1, 1, 0),
  );
  const mesh = createGuiMesh(material);
  mesh.name = 'GUIChrome';
  mesh.frustumCulled = false;
  const chrome: IGUIControlChrome = { material, mesh, state: material.uniforms as unknown as GUIChromeState };
  mesh.userData.guiChrome = chrome;
  return chrome;
}

export function bindChromeTexture(
  material: IUniformMaterial,
  slot: GUIChromeMapSlot,
  texture: OdysseyTexture | null,
): void {
  TextureLoader.assignMaterialTexture(material, texture, slot);
  const hasKey = HAS_UNIFORM[slot];
  if(material.uniforms[hasKey]){
    material.uniforms[hasKey].value = isOdysseyTexture(texture) ? 1 : 0;
  }
  material.uniformsNeedUpdate = true;
  material.needsUpdate = true;
}

export function clearChromeTexture(material: IUniformMaterial, slot: GUIChromeMapSlot): void {
  bindChromeTexture(material, slot, null);
}
