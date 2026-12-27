import { Color, Vector4 } from "@math";

/** A material uniform: a value the GUI renderer reads each frame. */
export interface GUIUniform<T = any> {
  value: T;
}

/**
 * A material described only by its uniforms and a few flags. TextureLoader
 * assigns textures into its uniforms by slot; the WebGPU GUI reads them.
 */
export interface IUniformMaterial {
  uniforms: Record<string, GUIUniform>;
  defines?: Record<string, string>;
  visible?: boolean;
  transparent?: boolean;
  depthTest?: boolean;
  depthWrite?: boolean;
  alphaTest?: number;
  needsUpdate?: boolean;
  uniformsNeedUpdate?: boolean;
  userData?: Record<string, any>;
}

/** Whether a value is a uniform-based material. */
export function isUniformMaterial(material: unknown): material is IUniformMaterial {
  return !!material && typeof material === 'object' && typeof (material as IUniformMaterial).uniforms === 'object' && (material as IUniformMaterial).uniforms !== null;
}

/** The uniforms of GUI chrome and text: border, corner and fill maps, their highlight maps, tints and opacities. */
export function createGuiUniforms(): Record<string, GUIUniform> {
  return {
    diffuse: { value: new Color(1, 1, 1) },
    opacity: { value: 1 },
    map: { value: null },
    uvTransform: { value: null },
    alphaTest: { value: 1 },
    bounds: { value: new Vector4(0, 0, 0, 0) },
    scissorBounds: { value: new Vector4(0, 0, 0, 0) },
    edgeMap: { value: null },
    cornerMap: { value: null },
    fillMap: { value: null },
    highlightEdgeMap: { value: null },
    highlightCornerMap: { value: null },
    highlightFillMap: { value: null },
    hasEdgeMap: { value: 0 },
    hasCornerMap: { value: 0 },
    hasFillMap: { value: 0 },
    hasHighlightEdgeMap: { value: 0 },
    hasHighlightCornerMap: { value: 0 },
    hasHighlightFillMap: { value: 0 },
    hovered: { value: 0 },
    hoverMode: { value: 0 },
    highlightDiffuse: { value: new Color(1, 1, 0) },
    fillDiffuse: { value: new Color(1, 1, 1) },
    edgeOpacity: { value: 1 },
    fillOpacity: { value: 1 },
    highlightFillOpacity: { value: 1 },
    enableFrame: { value: 1 },
    enableFill: { value: 1 },
    fillFlipY: { value: 0 },
  };
}

/**
 * The state of a GUI chrome or text mesh: its uniforms (maps, tints,
 * opacities, hover) and visibility. The WebGPU GUI draws from it; nothing
 * here is renderer-specific.
 */
export class GUIMaterial implements IUniformMaterial {
  readonly isGuiMaterial = true;
  name = '';
  uniforms: Record<string, GUIUniform> = createGuiUniforms();
  /** GUI_SORT marks GUI materials for TextureLoader (no depth, always blended). */
  defines: Record<string, string> = { GUI_SORT: '' };
  visible = true;
  transparent = true;
  depthTest = false;
  depthWrite = false;
  alphaTest = 0;
  /** 1 normal (alpha) blending, 2 additive. */
  blending = 1;
  needsUpdate = false;
  uniformsNeedUpdate = false;
  userData: Record<string, any> = {};

  dispose(): void {}
}
