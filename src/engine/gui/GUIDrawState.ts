/**
 * Renderer-neutral GUI draw state: what a control's chrome and text look
 * like this frame, as plain data any renderer can draw. The GUI code writes
 * these records; the WebGPU GUI reads them directly.
 *
 * @file GUIDrawState.ts
 */

/**
 * Name prefix of textures a renderer draws itself (GUI 3D views): stored
 * top-down, so the GUI flips their v.
 */
export const GUI_RENDER_TARGET_PREFIX = '__gui_rt_';

/** The views behind {@link GUI_RENDER_TARGET_PREFIX} textures, by texture name. */
export const GUI_RENDER_TARGETS = new Map<string, object>();

/** An image the game paints itself rather than loads: top-down RGBA pixels. */
export interface GUIImage {
  pixels: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
  /** Upload only the full-size picture, no smaller levels (font sheets: their letters sit edge to edge). */
  oneLevel?: boolean;
}

/**
 * Painted images by lowercased texture name. A renderer resolving a GUI
 * texture looks here before the game's resources.
 */
export const GUI_IMAGES = new Map<string, GUIImage>();

/** A texture the GUI bound, identified by its resref. */
export interface GUITextureRef {
  name?: string;
}

export interface GUIValue<T> {
  value: T;
}

export interface GUIRgb {
  r: number;
  g: number;
  b: number;
}

/**
 * Chrome (border frame, highlight frame and fill) state: the six maps, their
 * presence flags, tints, opacities, hover and enable flags.
 */
export interface GUIChromeState {
  edgeMap: GUIValue<GUITextureRef | null>;
  cornerMap: GUIValue<GUITextureRef | null>;
  fillMap: GUIValue<GUITextureRef | null>;
  highlightEdgeMap: GUIValue<GUITextureRef | null>;
  highlightCornerMap: GUIValue<GUITextureRef | null>;
  highlightFillMap: GUIValue<GUITextureRef | null>;
  hasEdgeMap: GUIValue<number>;
  hasCornerMap: GUIValue<number>;
  hasFillMap: GUIValue<number>;
  hasHighlightEdgeMap: GUIValue<number>;
  hasHighlightCornerMap: GUIValue<number>;
  hasHighlightFillMap: GUIValue<number>;
  diffuse: GUIValue<GUIRgb>;
  highlightDiffuse: GUIValue<GUIRgb>;
  fillDiffuse: GUIValue<GUIRgb>;
  opacity: GUIValue<number>;
  edgeOpacity: GUIValue<number>;
  fillOpacity: GUIValue<number>;
  /** Extra opacity of the highlight's fill. */
  highlightFillOpacity?: GUIValue<number>;
  /** 1 while hovered. */
  hovered: GUIValue<number>;
  /** 0 swaps border for highlight, 1 lays the highlight over the border. */
  hoverMode: GUIValue<number>;
  enableFrame: GUIValue<number>;
  enableFill: GUIValue<number>;
  /** Flip the fill's v. */
  fillFlipY: GUIValue<number>;
}

/** An untextured coloured rectangle in its mesh's space (letterbox bars). */
export interface GUISolidQuad {
  color: GUIRgb;
  opacity: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  /** Draw only a frame this many GUI units thick (unscaled by the node) instead of filling. */
  outline?: number;
}

/** A grid whose corner points sit on the sprite's corners; row 0 is the top one. */
export interface GUISpriteCells {
  /** One byte per point, row by row; zero draws nothing there. */
  readonly data: Uint8Array;
  readonly columns: number;
  readonly rows: number;
  /** Width and height of each copy, in grid steps. */
  readonly span: number;
}

/**
 * A textured rectangle in its mesh's space (map art, markers). With a mask
 * it is the map's fog of war: the texture tiled `tileX` × `tileY` times
 * (averaged with a half-tile offset), its alpha read from the mask.
 */
export interface GUISprite {
  /** Texture resref (or a {@link GUI_RENDER_TARGET_PREFIX} name); none draws the colour. */
  texture: string | null;
  color: GUIRgb;
  opacity: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  mask?: GUIMask | null;
  /** Draw a copy at each set point of a grid laid over the rectangle, in place of one filling it. */
  cells?: GUISpriteCells | null;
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
export interface GUIVoidSource {
  guiTargetKind: 'void';
  visible: boolean;
  width: number;
  height: number;
  /** Position in the fog loop, 0..1. */
  fogTime: number;
  heightOverWidth: number;
  color: GUIRgb;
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

/** Name prefix of {@link GUIMask} textures. */
export const GUI_MASK_PREFIX = '__gui_mask_';

/**
 * A one-byte-per-texel alpha mask the game updates (explored map cells),
 * rows bottom-up, uploaded again when `revision` changes.
 */
export interface GUIMask {
  name: string;
  data: Uint8Array;
  width: number;
  height: number;
  revision: number;
}

/** Text state: the font map, tint and opacity. */
export interface GUITextState {
  map: GUIValue<GUITextureRef | null>;
  diffuse: GUIValue<GUIRgb>;
  opacity: GUIValue<number>;
}

/** Glyph quads from GUIFont (xy from the text origin, y up; four corners per glyph). */
export interface GUITextLayout {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint16Array | Uint32Array;
  /** 1 for each glyph drawn white whatever the text's colour; unset when there are none. */
  white?: Uint8Array;
}
