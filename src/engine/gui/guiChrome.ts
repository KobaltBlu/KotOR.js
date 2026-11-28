import * as THREE from "three";
import { Color } from "@math";
import type { GuiChromeState } from "@engine/gui/GuiDrawState";
import type { GUIChromeMapSlot, IGUIControlChrome } from "@engine/interface/gui/IGUIControlChrome";
import { GameState } from "@engine/runtime/GameState";
import { TextureLoader } from "@engine/loaders";
import { asGuiSize, asExtentInt, writeOrthoAlignedPlanePositions } from "@engine/gui/GUICoord";
export {
  GUI_CHROME_REGION_CORNER,
  GUI_CHROME_REGION_EDGE,
  GUI_CHROME_REGION_FILL,
  buildChromeGeometryForControl,
  buildChromeGeometryFromWorldQuads,
  buildFillChromeGeometry,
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
export function chromeTextureGuiSize(texture: THREE.Texture | null | undefined): number {
  if(!(texture instanceof THREE.Texture)){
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

const HAS_UNIFORM: Record<GUIChromeMapSlot, string> = {
  edgeMap: 'hasEdgeMap',
  cornerMap: 'hasCornerMap',
  fillMap: 'hasFillMap',
  highlightEdgeMap: 'hasHighlightEdgeMap',
  highlightCornerMap: 'hasHighlightCornerMap',
  highlightFillMap: 'hasHighlightFillMap',
};

/** Create the shared odyssey-gui chrome ShaderMaterial. */
export function createGuiChromeMaterial(
  borderColor: Color,
  highlightColor: Color,
): THREE.ShaderMaterial {
  const shader = GameState.ShaderManager.Shaders.get('odyssey-gui');
  const material = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([shader.getUniforms()]),
    vertexShader: shader.getVertex(),
    fragmentShader: shader.getFragment(),
    side: THREE.FrontSide,
    fog: false,
    visible: true,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    defines: {
      GUI_SORT: '',
      GUI_CHROME: '',
      // Three.js UV chunks only declare/pass vUv when USE_UV is set.
      USE_UV: '',
    },
  });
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
  const geometry = new THREE.BufferGeometry();
  const material = createGuiChromeMaterial(
    new Color(1, 1, 1),
    new Color(1, 1, 0),
  );
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'GUIChrome';
  mesh.frustumCulled = false;
  const chrome: IGUIControlChrome = { geometry, material, mesh, state: material.uniforms as unknown as GuiChromeState };
  mesh.userData.guiChrome = chrome;
  return chrome;
}

export function stampRegionAttribute(geometry: THREE.BufferGeometry, region: number): void {
  const pos = geometry.getAttribute('position');
  if(!pos) return;
  // Non-finite region (e.g. missing export → undefined) becomes NaN in Float32Array
  // and makes the chrome shader discard every fragment.
  const id = Number.isFinite(region) ? region : 0;
  const arr = new Float32Array(pos.count);
  arr.fill(id);
  geometry.setAttribute('region', new THREE.BufferAttribute(arr, 1));
}

export function layoutOrthoPlanePositions(
  geometry: THREE.BufferGeometry,
  width: number,
  height: number,
): void {
  const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
  if(!pos || pos.count < 4) return;
  writeOrthoAlignedPlanePositions(
    pos,
    Math.max(0, asExtentInt(width)),
    Math.max(0, asExtentInt(height)),
  );
  geometry.computeBoundingBox();
}

export function bindChromeTexture(
  material: THREE.ShaderMaterial,
  slot: GUIChromeMapSlot,
  texture: THREE.Texture | null,
): void {
  TextureLoader.assignMaterialTexture(material, texture, slot);
  const hasKey = HAS_UNIFORM[slot];
  if(material.uniforms[hasKey]){
    material.uniforms[hasKey].value = texture instanceof THREE.Texture ? 1 : 0;
  }
  if(texture instanceof THREE.Texture && material.uniforms.uvTransform && (texture as any).matrix){
    material.uniforms.uvTransform.value = (texture as any).matrix;
    texture.updateMatrix();
  }
  material.uniformsNeedUpdate = true;
  material.needsUpdate = true;
}

export function clearChromeTexture(material: THREE.ShaderMaterial, slot: GUIChromeMapSlot): void {
  bindChromeTexture(material, slot, null);
}
