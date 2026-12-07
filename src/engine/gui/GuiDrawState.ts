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

/** An image the game paints itself rather than loads: top-down RGBA pixels. */
export interface GuiImage {
  pixels: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
}

/**
 * Painted images by lowercased texture name. A renderer resolving a GUI
 * texture looks here before the game's resources.
 */
export const GUI_IMAGES = new Map<string, GuiImage>();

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
  /** Draw only a frame this many GUI units thick (unscaled by the node) instead of filling. */
  outline?: number;
}

/**
 * A textured rectangle in its mesh's space (map art, markers). With a mask
 * it is the map's fog of war: the texture tiled `tileX` × `tileY` times
 * (averaged with a half-tile offset), its alpha read from the mask.
 */
export interface GuiSprite {
  /** Texture resref (or a {@link GUI_RENDER_TARGET_PREFIX} name); none draws the colour. */
  texture: string | null;
  color: GuiRgb;
  opacity: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  mask?: GuiMask | null;
  tileX?: number;
  tileY?: number;
  /** Fade the outer edges to transparent with drifting noise (a menu background over the void). */
  edgeFade?: boolean;
  /** Seconds driving the edge noise. */
  time?: number;
  /** Sample the texture unfiltered, texel for pixel (the mouse cursor). */
  pixelated?: boolean;
}

/**
 * The menu void as a GUI render target (kind 'void'): the renderer draws it
 * into the named texture at `width` × `height` and the void sprite shows it.
 */
export interface GuiVoidSource {
  guiTargetKind: 'void';
  visible: boolean;
  width: number;
  height: number;
  /** Position in the fog loop, 0..1. */
  fogTime: number;
  heightOverWidth: number;
  color: GuiRgb;
  colorIntensity: number;
  intensity: number;
  /** God ray turn as (cos, sin). */
  godRayRotation: { x: number; y: number };
  /** Each fog layer's scroll in tiles: far xy, mid xy, near xy. */
  fogScroll: readonly number[];
  /** 0 steel fog, 1 space (stars behind the fog). */
  space: number;
  /** Seconds the stars twinkle by (wraps hourly). */
  seconds: number;
  /** Screen pixels per 1080-line pixel, so stars keep their density at any resolution. */
  pixelScale: number;
  /** Each star layer's drift in cells: far xy, mid xy, near xy. */
  starOffset: readonly number[];
  /** Each mote layer's drift in cells: far xy, mid xy, near xy. */
  moteOffset: readonly number[];
  /** How far the whole wash is graded toward `color`, 0..1. */
  grade: number;
}

/** Name prefix of {@link GuiMask} textures. */
export const GUI_MASK_PREFIX = '__gui_mask_';

/**
 * A one-byte-per-texel alpha mask the game updates (explored map cells),
 * rows bottom-up, uploaded again when `revision` changes.
 */
export interface GuiMask {
  name: string;
  data: Uint8Array;
  width: number;
  height: number;
  revision: number;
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
