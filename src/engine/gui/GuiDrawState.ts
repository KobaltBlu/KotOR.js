/**
 * Renderer-neutral GUI draw state: what a control's chrome and text look
 * like this frame, as plain data any renderer can draw. The GUI code writes
 * these records; the WebGPU GUI reads them directly.
 *
 * @file GuiDrawState.ts
 */

/**
 * Name prefix of textures a renderer draws itself (GUI 3D views): stored
 * top-down, so the GUI flips their v.
 */
export const GUI_RENDER_TARGET_PREFIX = '__gui_rt_';

/** The views behind {@link GUI_RENDER_TARGET_PREFIX} textures, by texture name. */
export const GUI_RENDER_TARGETS = new Map<string, object>();

/** A texture the GUI bound, identified by its resref. */
export interface GuiTextureRef {
  name?: string;
}

export interface GuiValue<T> {
  value: T;
}

export interface GuiRgb {
  r: number;
  g: number;
  b: number;
}

/**
 * Chrome (border frame, highlight frame and fill) state: the six maps, their
 * presence flags, tints, opacities, hover and enable flags.
 */
export interface GuiChromeState {
  edgeMap: GuiValue<GuiTextureRef | null>;
  cornerMap: GuiValue<GuiTextureRef | null>;
  fillMap: GuiValue<GuiTextureRef | null>;
  highlightEdgeMap: GuiValue<GuiTextureRef | null>;
  highlightCornerMap: GuiValue<GuiTextureRef | null>;
  highlightFillMap: GuiValue<GuiTextureRef | null>;
  hasEdgeMap: GuiValue<number>;
  hasCornerMap: GuiValue<number>;
  hasFillMap: GuiValue<number>;
  hasHighlightEdgeMap: GuiValue<number>;
  hasHighlightCornerMap: GuiValue<number>;
  hasHighlightFillMap: GuiValue<number>;
  diffuse: GuiValue<GuiRgb>;
  highlightDiffuse: GuiValue<GuiRgb>;
  fillDiffuse: GuiValue<GuiRgb>;
  opacity: GuiValue<number>;
  edgeOpacity: GuiValue<number>;
  fillOpacity: GuiValue<number>;
  /** 1 while hovered. */
  hovered: GuiValue<number>;
  /** 0 swaps border for highlight, 1 lays the highlight over the border. */
  hoverMode: GuiValue<number>;
  enableFrame: GuiValue<number>;
  enableFill: GuiValue<number>;
  /** Flip the fill's v. */
  fillFlipY: GuiValue<number>;
}

/** An untextured coloured rectangle in its mesh's space (letterbox bars). */
export interface GuiSolidQuad {
  color: GuiRgb;
  opacity: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** Text state: the font map, tint and opacity. */
export interface GuiTextState {
  map: GuiValue<GuiTextureRef | null>;
  diffuse: GuiValue<GuiRgb>;
  opacity: GuiValue<number>;
}

/** Glyph quads from GUIFont (xy from the text origin, y up; four corners per glyph). */
export interface GuiTextLayout {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array | Uint32Array;
}
