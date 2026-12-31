import { GUI_CHROME_REGION_EDGE, chromeWorldQuadCorners, type ChromeWorldQuad } from "@engine/gui/chromeGeometry";
import { GUI_RENDER_TARGET_PREFIX } from "@engine/gui/GUIDrawState";
import type { GUIChromeState, GUIRgb, GUISolidQuad, GUISprite, GUISpriteCells, GUITextLayout, GUITextState, GUITextureRef, GUIValue } from "@engine/gui/GUIDrawState";

/** A node of the game's GUI scene tree (menus, controls, their chrome and text meshes). */
export interface GUISceneNode {
  visible?: boolean;
  renderOrder?: number;
  matrixWorld?: { elements: ArrayLike<number> };
  material?: { visible?: boolean };
  children?: GUISceneNode[];
  /** Chrome, text and portal meshes carry their draw records. */
  userData?: { guiChrome?: GUIChromeSource; guiText?: GUITextSource; guiPortal?: GUIPortalSource; guiSolid?: GUISolidQuad; guiSprite?: GUISprite };
}

/** A chrome mesh's pieces and state. */
export interface GUIChromeSource {
  /** Replaced whole when the control's shape changes, never edited in place. */
  quads?: ChromeWorldQuad[];
  state?: GUIChromeState;
  /** Corner uvs (TL, TR, BL, BR) replacing a single piece's. */
  uvs?: ArrayLike<number>;
  /** The fill's edges fade over the void across this band (fraction of the fill); 0 or absent for none. */
  edgeFade?: number;
  /** Seconds driving the edge noise. */
  time?: number;
  /** The draw list's own reading of `quads`. */
  packed?: PackedQuads;
}

/**
 * A chrome mesh's pieces end to end in one array: each piece's kind, then each
 * piece's corners (TL, TR, BL, BR) as four xy pairs and four uv pairs.
 */
interface PackedQuads {
  quads: ChromeWorldQuad[];
  data: Float64Array;
}

/** A text mesh's glyph layout and material state. */
export interface GUITextSource {
  layout?: GUITextLayout;
  /** The glyphs to draw, from `first` up to `end`; all of them when absent. */
  lines?: { first: number; end: number };
  /** Draw the text in black one unit off each corner first. */
  outline?: boolean;
  /** World text: how far above its point it shows, in font pixels. */
  rise?: number;
  /** World text that keeps the place on screen it first came up at. */
  fixed?: boolean;
  /** That place, once drawn (-1 to 1 across and up). */
  place?: [number, number];
  material?: { visible?: boolean; uniforms?: GUITextState };
}

/**
 * A separately built GUI scene shown through a quad (list box contents):
 * its nodes are drawn through the quad's transform, clipped to the quad's
 * local rectangle, at the quad's place in the draw order.
 */
export interface GUIPortalSource {
  root: GUISceneNode;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Camera-facing sprites placed in the 3D world, drawn under the GUI: each
 * node's world position seen through the world camera. Sprite nodes (target
 * reticles) are sized by their world scale in world units; text nodes
 * (floating combat text, object labels) keep a constant size on screen, their
 * world scale giving clip units per glyph unit.
 */
export interface GUIWorldSprites {
  nodes: readonly GUISceneNode[];
  /** World camera view matrix (column-major). */
  view: ArrayLike<number>;
  /** World camera projection (column-major). */
  projection: ArrayLike<number>;
}

/**
 * Vertex layout: clip xy, uv, border tint rgba, highlight tint rgba,
 * mode (0 border, 1 highlight where it has alpha, 2 highlight over border), opacity.
 */
export const GUI_VERTEX_FLOATS = 14;

/**
 * Mode of a font glyph: the highlight tint carries the glyph's rect in its
 * atlas (u0, v0, u1 in rgb, v1 in alpha) and the shader filters within it.
 */
export const GUI_MODE_GLYPH = 5;

/** Offset of each time a text is drawn, and whether that time is black. */
type TextPass = readonly [x: number, y: number, black: boolean];
const PLAIN_PASSES: readonly TextPass[] = [[0, 0, false]];
const OUTLINED_PASSES: readonly TextPass[] = [[-1, 1, true], [1, 1, true], [1, -1, true], [-1, -1, true], [0, 0, false]];
const BLACK: GUIRgb = { r: 0, g: 0, b: 0 };

/** A run of triangles sharing one texture pair and clip. */
export interface GUIBatch {
  border: string | null;
  highlight: string | null;
  first: number;
  count: number;
  /** Scissor rectangle in NDC (x0, y0, x1, y1), or null for the full target. */
  clip: readonly number[] | null;
  /** Sampled unfiltered. */
  pixelated: boolean;
}

interface Item {
  order: number;
  z: number;
  seq: number;
  border: string | null;
  highlight: string | null;
  clip: readonly number[] | null;
  pixelated: boolean;
  /** Where its vertex floats (triangle list) start in the staging buffer, and how many. */
  start: number;
  length: number;
  /** A portal's own items, sorted, drawn in its place. */
  children: Item[] | null;
}

/**
 * Builds the GUI's frame: every visible control's chrome pieces and text
 * glyphs as clip-space triangles, in the order the GUI draws them
 * (render order, then back to front, then tree order), batched by texture.
 */
export class GpuGUIDrawList {
  /** Picks the picture a font is drawn from, given the screen pixels one of the font's covers. */
  static fontPicture: (font: string, scale: number) => string = (font) => font;

  vertices = new Float32Array(0);
  vertexCount = 0;
  readonly batches: GUIBatch[] = [];
  /**
   * The target's size in pixels, when known: each text item is moved by under
   * half a pixel so its glyphs start on whole pixels, as the games draw text.
   * Unscaled glyphs then map texel to pixel and stay crisp under filtering.
   */
  pixelGrid: { width: number; height: number } | null = null;
  private readonly items: Item[] = [];
  private readonly pool: Item[] = [];
  private readonly mvp = new Float64Array(16);
  private out: Item[] = this.items;
  /**
   * Every item's vertices this build, written in place as they are emitted
   * (an item's are contiguous: each is finished before the next begins).
   */
  private staging = new Float32Array(1024);
  private staged = 0;
  private clip: readonly number[] | null = null;
  private seq = 0;

  /**
   * @param root the GUI scene
   * @param viewProjection the GUI camera's projection × view (column-major)
   * @param world sprites in the 3D world, drawn beneath the GUI
   */
  build(root: GUISceneNode | undefined, viewProjection: ArrayLike<number>, world?: GUIWorldSprites): void {
    this.release(this.items);
    this.items.length = 0;
    this.batches.length = 0;
    this.vertexCount = 0;
    this.out = this.items;
    this.clip = null;
    this.seq = 0;
    this.staged = 0;
    if (world) this.collectWorld(world, viewProjection);
    if (root && root.visible !== false) this.collect(root, viewProjection);
    if (!this.items.length) return;
    let floats = 0;
    const count = (items: Item[]): void => {
      for (const item of items) {
        floats += item.length;
        if (item.children) count(item.children);
      }
    };
    count(this.items);
    if (this.vertices.length < floats) this.vertices = new Float32Array(Math.max(floats, this.vertices.length * 2, 1024));
    let offset = 0;
    let batch: GUIBatch | null = null;
    // Items drawn in the order they were emitted lie end to end: copied in one go.
    let runStart = 0, runEnd = 0, runAt = 0;
    const flush = (): void => {
      if (runEnd > runStart) this.vertices.set(this.staging.subarray(runStart, runEnd), runAt);
    };
    const flatten = (items: Item[]): void => {
      for (const item of items) {
        if (item.children) {
          flatten(item.children);
          continue;
        }
        if (item.length === 0) continue;
        if (item.start !== runEnd) {
          flush();
          runStart = item.start;
          runAt = offset;
        }
        runEnd = item.start + item.length;
        const first = offset / GUI_VERTEX_FLOATS;
        const n = item.length / GUI_VERTEX_FLOATS;
        offset += item.length;
        if (batch && batch.border === item.border && batch.highlight === item.highlight && batch.clip === item.clip && batch.pixelated === item.pixelated) {
          batch.count += n;
        } else {
          batch = { border: item.border, highlight: item.highlight, first, count: n, clip: item.clip, pixelated: item.pixelated };
          this.batches.push(batch);
        }
      }
    };
    flatten(this.items);
    flush();
    this.vertexCount = offset / GUI_VERTEX_FLOATS;
  }

  /** Gather a visible subtree's items into the current output, sorted. */
  private collect(root: GUISceneNode, viewProjection: ArrayLike<number>): void {
    this.visit(root, viewProjection);
    this.out.sort(byDrawOrder);
  }

  private visit(node: GUISceneNode, viewProjection: ArrayLike<number>): void {
    if (node.visible === false) return;
    const data = node.userData;
    if (data) {
      if (data.guiChrome) this.emitChrome(node, data.guiChrome, viewProjection, this.seq++);
      else if (data.guiText) this.emitText(node, data.guiText, viewProjection, this.seq++);
      else if (data.guiPortal) this.emitPortal(node, data.guiPortal, viewProjection, this.seq++);
      else if (data.guiSolid) this.emitSolid(node, data.guiSolid, viewProjection, this.seq++);
      else if (data.guiSprite) this.emitSprite(node, data.guiSprite, viewProjection, this.seq++);
    }
    const children = node.children;
    if (!children) return;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      if (child.visible !== false) this.visit(child, viewProjection);
    }
  }

  /** World sprites as billboards: view-space quads around each node's position. */
  private collectWorld(world: GUIWorldSprites, ui: ArrayLike<number>): void {
    const v = world.view, p = world.projection, m = this.mvp;
    for (const node of world.nodes) {
      const sprite = node.userData?.guiSprite, text = node.userData?.guiText, w = node.matrixWorld?.elements;
      if ((!sprite?.texture && !text) || !w || node.visible === false || node.material?.visible === false) continue;
      let sx = Math.hypot(w[0], w[1], w[2]), sy = Math.hypot(w[4], w[5], w[6]);
      // Centre in view space, then the projection; the quad spans the view's x and y.
      const cx = v[0] * w[12] + v[4] * w[13] + v[8] * w[14] + v[12];
      const cy = v[1] * w[12] + v[5] * w[13] + v[9] * w[14] + v[13];
      const cz = v[2] * w[12] + v[6] * w[13] + v[10] * w[14] + v[14];
      if (text && p[15] === 0) {
        // As large as text in the interface, whatever the window, distance or field of view.
        sx *= ui[0] / p[0];
        sy *= ui[5] / p[5];
      }
      const width = sx, height = sy;
      if (text && p[15] === 0) {
        sx *= -cz;
        sy *= -cz;
      }
      m.fill(0);
      for (let r = 0; r < 4; r++) {
        m[r] = p[r] * sx;
        m[4 + r] = p[4 + r] * sy;
        m[12 + r] = p[r] * cx + p[4 + r] * cy + p[8 + r] * cz + p[12 + r];
      }
      if (text?.fixed && (text.place || m[15] > 1e-6)) {
        text.place ??= [m[12] / m[15], m[13] / m[15]];
        // The same size as in the world, at a depth of one.
        for (let r = 0; r < 4; r++) {
          m[r] = p[r] * width;
          m[4 + r] = p[4 + r] * height;
        }
        m[12] = text.place[0];
        m[13] = text.place[1];
        m[14] = p[14] - p[10];
        m[15] = 1;
      }
      if (m[15] <= 1e-6) continue; // behind the camera
      if (text) {
        if (text.rise) for (let r = 0; r < 4; r++) m[12 + r] += m[4 + r] * text.rise;
        this.textItem(text, -Infinity, 0, this.seq++);
        continue;
      }
      const item = this.item(-Infinity, 0, this.seq++, sprite.texture.toLowerCase(), null);
      const xs = [sprite.minX, sprite.maxX, sprite.minX, sprite.maxX], ys = [sprite.maxY, sprite.maxY, sprite.minY, sprite.minY];
      const us = [0, 1, 0, 1], vs = [1, 1, 0, 0];
      for (const q of QUAD_ORDER) this.vertex(item, xs[q], ys[q], us[q], vs[q], sprite.color, sprite.opacity, sprite.color, 0, 0, 1);
      this.items.push(item);
    }
  }

  private emitPortal(node: GUISceneNode, portal: GUIPortalSource, viewProjection: ArrayLike<number>, seq: number): void {
    if (node.material?.visible === false || !portal.root || portal.root.visible === false) return;
    if (!this.prepare(node, viewProjection)) return;
    const m = Float64Array.from(this.mvp);
    // The portal's rectangle on screen, inside any enclosing clip.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const x of [portal.left, portal.right]) {
      for (const y of [portal.bottom, portal.top]) {
        const w = m[3] * x + m[7] * y + m[15] || 1;
        const cx = (m[0] * x + m[4] * y + m[12]) / w, cy = (m[1] * x + m[5] * y + m[13]) / w;
        x0 = Math.min(x0, cx); x1 = Math.max(x1, cx); y0 = Math.min(y0, cy); y1 = Math.max(y1, cy);
      }
    }
    const outer = this.clip;
    if (outer) {
      x0 = Math.max(x0, outer[0]); y0 = Math.max(y0, outer[1]); x1 = Math.min(x1, outer[2]); y1 = Math.min(y1, outer[3]);
    }
    if (x1 <= x0 || y1 <= y0) return;
    const item = this.item(node.renderOrder ?? 0, node.matrixWorld!.elements[14], seq, null, null);
    const children: Item[] = [];
    const savedOut = this.out, savedClip = this.clip;
    this.out = children;
    this.clip = [x0, y0, x1, y1];
    this.collect(portal.root, m);
    this.out = savedOut;
    this.clip = savedClip;
    item.children = children;
    this.out.push(item);
  }

  private release(items: Item[]): void {
    for (const item of items) {
      if (item.children) this.release(item.children);
      item.children = null;
      this.pool.push(item);
    }
  }

  private item(order: number, z: number, seq: number, border: string | null, highlight: string | null): Item {
    const item = this.pool.pop() ?? { order: 0, z: 0, seq: 0, border: null, highlight: null, clip: null, pixelated: false, start: 0, length: 0, children: null };
    item.order = order; item.z = z; item.seq = seq; item.border = border; item.highlight = highlight;
    item.pixelated = false;
    item.clip = this.clip;
    item.children = null;
    item.start = this.staged;
    item.length = 0;
    return item;
  }

  /** mvp = viewProjection × the mesh's world matrix; false when the mesh has none. */
  private prepare(node: GUISceneNode, viewProjection: ArrayLike<number>): boolean {
    const w = node.matrixWorld?.elements;
    if (!w) return false;
    const p = viewProjection, m = this.mvp;
    const p0 = p[0], p1 = p[1], p2 = p[2], p3 = p[3], p4 = p[4], p5 = p[5], p6 = p[6], p7 = p[7];
    const p8 = p[8], p9 = p[9], p10 = p[10], p11 = p[11], p12 = p[12], p13 = p[13], p14 = p[14], p15 = p[15];
    for (let c = 0; c < 16; c += 4) {
      const x = w[c], y = w[c + 1], z = w[c + 2], t = w[c + 3];
      m[c] = p0 * x + p4 * y + p8 * z + p12 * t;
      m[c + 1] = p1 * x + p5 * y + p9 * z + p13 * t;
      m[c + 2] = p2 * x + p6 * y + p10 * z + p14 * t;
      m[c + 3] = p3 * x + p7 * y + p11 * z + p15 * t;
    }
    return true;
  }

  private emitChrome(node: GUISceneNode, chrome: GUIChromeSource, viewProjection: ArrayLike<number>, seq: number): void {
    const s = chrome.state, quads = chrome.quads;
    if (!s || !quads?.length || node.material?.visible === false || !node.matrixWorld?.elements) return;
    const order = node.renderOrder ?? 0, z = node.matrixWorld.elements[14];
    const mode = s.hovered.value < 0.5 ? 0 : s.hoverMode.value < 0.5 ? 1 : 2;
    const opacity = s.opacity.value;
    // Most controls draw one kind of piece, or none: settled here for each kind, not for each piece.
    const frames = !(s.enableFrame.value < 0.5), fills = !(s.enableFill.value < 0.5), lit = mode !== 0;
    const edgeBorder = frames && s.hasEdgeMap.value > 0.5 ? textureName(s.edgeMap) : null;
    const edgeHighlight = frames && lit && s.hasHighlightEdgeMap.value > 0.5 ? textureName(s.highlightEdgeMap) : null;
    const cornerBorder = frames && s.hasCornerMap.value > 0.5 ? textureName(s.cornerMap) : null;
    const cornerHighlight = frames && lit && s.hasHighlightCornerMap.value > 0.5 ? textureName(s.highlightCornerMap) : null;
    const fillBorder = fills && s.hasFillMap.value > 0.5 ? textureName(s.fillMap) : null;
    const fillHighlight = fills && lit && s.hasHighlightFillMap.value > 0.5 ? textureName(s.highlightFillMap) : null;
    if (!edgeBorder && !edgeHighlight && !cornerBorder && !cornerHighlight && !fillBorder && !fillHighlight) return;
    let prepared = false;
    let packed = chrome.packed;
    if (!packed || packed.quads !== quads) packed = chrome.packed = packQuads(quads);
    const pieces = packed.data, count = quads.length;
    for (let q = 0; q < count; q++) {
      const kind = pieces[q];
      const frame = kind !== PIECE_FILL, edge = kind === PIECE_EDGE;
      const border = edge ? edgeBorder : frame ? cornerBorder : fillBorder;
      const highlight = edge ? edgeHighlight : frame ? cornerHighlight : fillHighlight;
      if (!border && !highlight) continue;
      if (!prepared) prepared = this.prepare(node, viewProjection);
      const alpha = frame ? s.edgeOpacity.value : s.fillOpacity.value;
      const highlightAlpha = frame ? alpha : alpha * (s.highlightFillOpacity?.value ?? 1);
      const tint = frame ? s.diffuse.value : s.fillDiffuse.value;
      const highlightTint = frame ? s.highlightDiffuse.value : s.fillDiffuse.value;
      const item = this.item(order, z, seq, border, highlight);
      const at = count + q * PIECE_FLOATS, cornerUv = at + 8;
      const own = count === 1 && chrome.uvs ? chrome.uvs : null;
      const uvs = own ?? pieces, uv = own ? 0 : cornerUv;
      // A renderer-drawn texture is top-down: flip it as well.
      const flip = (!frame && s.fillFlipY.value > 0.5) !== !!border?.startsWith(GUI_RENDER_TARGET_PREFIX);
      const fade = !frame && border && !highlight ? chrome.edgeFade ?? 0 : 0;
      // Corners 0 TL, 1 TR, 2 BL, 3 BR: triangles (0,2,1) (2,3,1) as the chrome mesh.
      if (fade > 0) {
        for (const v of QUAD_ORDER) {
          // Faded over the void: position across the fill, the clock and the band.
          const across = { r: pieces[cornerUv + v * 2], g: pieces[cornerUv + v * 2 + 1], b: chrome.time ?? 0 };
          this.vertex(item, pieces[at + v * 2], pieces[at + v * 2 + 1], uvs[uv + v * 2], flip ? 1 - uvs[uv + v * 2 + 1] : uvs[uv + v * 2 + 1],
            tint, alpha, across, fade, 4, opacity);
        }
      } else {
        const borderAlpha = border ? alpha : 0, lit = highlight ? highlightAlpha : 0;
        // Corners in triangle order; the second triangle's shared two are copies.
        for (let i = 0; i < 6; i++) {
          if (i === 3 || i === 5) {
            this.repeatVertex(item, i === 3 ? 2 : 3);
            continue;
          }
          const v = QUAD_ORDER[i];
          this.vertex(item, pieces[at + v * 2], pieces[at + v * 2 + 1], uvs[uv + v * 2], flip ? 1 - uvs[uv + v * 2 + 1] : uvs[uv + v * 2 + 1],
            tint, borderAlpha, highlightTint, lit, mode, opacity);
        }
      }
      this.out.push(item);
    }
  }

  private emitSolid(node: GUISceneNode, solid: GUISolidQuad, viewProjection: ArrayLike<number>, seq: number): void {
    if (node.material?.visible === false || !this.prepare(node, viewProjection)) return;
    const item = this.item(node.renderOrder ?? 0, node.matrixWorld!.elements[14], seq, null, null);
    const quad = (x0: number, x1: number, y0: number, y1: number): void => {
      const xs = [x0, x1, x0, x1], ys = [y1, y1, y0, y0];
      for (const v of QUAD_ORDER) this.vertex(item, xs[v], ys[v], 0, 0, solid.color, solid.opacity, solid.color, 0, 0, 1);
    };
    const { minX, maxX, minY, maxY, outline } = solid;
    if (outline && outline > 0) {
      // Thickness in GUI units: undo the node's own scale.
      const m = node.matrixWorld!.elements;
      const tx = Math.min(outline / (Math.hypot(m[0], m[1], m[2]) || 1), (maxX - minX) / 2);
      const ty = Math.min(outline / (Math.hypot(m[4], m[5], m[6]) || 1), (maxY - minY) / 2);
      quad(minX, maxX, maxY - ty, maxY);
      quad(minX, maxX, minY, minY + ty);
      quad(minX, minX + tx, minY + ty, maxY - ty);
      quad(maxX - tx, maxX, minY + ty, maxY - ty);
    } else {
      quad(minX, maxX, minY, maxY);
    }
    this.out.push(item);
  }

  private emitSprite(node: GUISceneNode, sprite: GUISprite, viewProjection: ArrayLike<number>, seq: number): void {
    if (node.material?.visible === false || !this.prepare(node, viewProjection)) return;
    const texture = sprite.texture ? sprite.texture.toLowerCase() : null;
    const mask = sprite.mask ?? null;
    if (mask && !texture) return;
    if (sprite.cells) {
      this.emitCells(node, sprite, sprite.cells, texture, seq);
      return;
    }
    const item = this.item(node.renderOrder ?? 0, node.matrixWorld!.elements[14], seq, texture, mask ? mask.name : null);
    item.pixelated = !!sprite.pixelated;
    const flip = !!texture?.startsWith(GUI_RENDER_TARGET_PREFIX);
    const tileX = sprite.tileX ?? 1, tileY = sprite.tileY ?? 1;
    const extra = _spriteExtra;
    // Corners TL, TR, BL, BR in triangle order; the second triangle's shared two are copies.
    for (let i = 0; i < 6; i++) {
      if (i === 3 || i === 5) {
        this.repeatVertex(item, i === 3 ? 2 : 3);
        continue;
      }
      const corner = QUAD_ORDER[i], right = corner & 1, up = corner < 2 ? 1 : 0;
      const x = right ? sprite.maxX : sprite.minX, y = up ? sprite.maxY : sprite.minY;
      if (mask) {
        // Mask rows run bottom-up; the GPU texture's v runs top-down.
        extra.r = right; extra.g = 1 - up; extra.b = 0;
        this.vertex(item, x, y, right * tileX, up * tileY, sprite.color, 1, extra, 0, 3, sprite.opacity);
      } else if (sprite.edgeFade) {
        extra.r = right; extra.g = up; extra.b = sprite.time ?? 0;
        this.vertex(item, x, y, right, flip ? 1 - up : up, sprite.color, 1, extra, 0, 4, sprite.opacity);
      } else {
        this.vertex(item, x, y, right, flip ? 1 - up : up, sprite.color, sprite.opacity, sprite.color, 0, 0, 1);
      }
    }
    this.out.push(item);
  }

  /** A copy of the sprite centred on each set grid point, leaving out those outside the target. */
  private emitCells(node: GUISceneNode, sprite: GUISprite, cells: GUISpriteCells, texture: string | null, seq: number): void {
    const { data, columns, rows, span } = cells;
    if (columns < 2 || rows < 2) return;
    const m = this.mvp;
    const stepX = (sprite.maxX - sprite.minX) / (columns - 1), stepY = (sprite.maxY - sprite.minY) / (rows - 1);
    const halfX = stepX * span / 2, halfY = stepY * span / 2;
    const reachX = Math.abs(m[0]) * halfX + Math.abs(m[4]) * halfY, reachY = Math.abs(m[1]) * halfX + Math.abs(m[5]) * halfY;
    const item = this.item(node.renderOrder ?? 0, node.matrixWorld!.elements[14], seq, texture, null);
    item.pixelated = !!sprite.pixelated;
    for (let row = 0; row < rows; row++) {
      const y = sprite.maxY - row * stepY;
      for (let column = 0; column < columns; column++) {
        if (!data[row * columns + column]) continue;
        const x = sprite.minX + column * stepX;
        if (Math.abs(m[0] * x + m[4] * y + m[12]) - reachX >= 1 || Math.abs(m[1] * x + m[5] * y + m[13]) - reachY >= 1) continue;
        for (const v of QUAD_ORDER) {
          const right = v & 1, top = v < 2 ? 1 : 0;
          this.vertex(item, right ? x + halfX : x - halfX, top ? y + halfY : y - halfY, right, top, sprite.color, sprite.opacity, sprite.color, 0, 0, 1);
        }
      }
    }
    this.out.push(item);
  }

  private emitText(node: GUISceneNode, text: GUITextSource, viewProjection: ArrayLike<number>, seq: number): void {
    const layout = text.layout, uniforms = text.material?.uniforms;
    if (!layout?.indices.length || !uniforms || text.material?.visible === false) return;
    const font = textureName(uniforms.map);
    if (!font || !this.prepare(node, viewProjection)) return;
    this.textItem(text, node.renderOrder ?? 0, node.matrixWorld!.elements[14], seq);
  }

  /** A text mesh's glyphs through the current mvp. */
  private textItem(text: GUITextSource, order: number, z: number, seq: number): void {
    const layout = text.layout, uniforms = text.material?.uniforms;
    if (!layout?.indices.length || !uniforms || text.material?.visible === false) return;
    const map = textureName(uniforms.map);
    if (!map) return;
    const font = GpuGUIDrawList.fontPicture(map, this.pixelsPerUnit());
    const item = this.item(order, z, seq, font, null);
    const { positions, uvs, indices, white } = layout;
    const tint = uniforms.diffuse.value, alpha = uniforms.opacity.value;
    // Each glyph is four corners; its rect in the atlas rides in the highlight
    // tint so the shader keeps every sample inside it.
    const rect = { r: 0, g: 0, b: 0 };
    let rectGlyph = -1, rectV1 = 0;
    // Six indices to a glyph.
    const from = text.lines ? text.lines.first * 6 : 0;
    const to = text.lines ? Math.min(indices.length, text.lines.end * 6) : indices.length;
    for (const [dx, dy, black] of text.outline ? OUTLINED_PASSES : PLAIN_PASSES) for (let i = from; i < to; i++) {
      const v = indices[i];
      const glyph = v >> 2;
      if (glyph !== rectGlyph) {
        rectGlyph = glyph;
        const at = glyph * 8;
        let u0 = Infinity, v0 = Infinity, u1 = -Infinity, v1 = -Infinity;
        for (let c = 0; c < 8; c += 2) {
          const u = uvs[at + c], w = uvs[at + c + 1];
          if (u < u0) u0 = u;
          if (u > u1) u1 = u;
          if (w < v0) v0 = w;
          if (w > v1) v1 = w;
        }
        rect.r = u0; rect.g = v0; rect.b = u1; rectV1 = v1;
      }
      this.vertex(item, positions[v * 2] + dx, positions[v * 2 + 1] + dy, uvs[v * 2], uvs[v * 2 + 1], black ? BLACK : white?.[glyph] ? WHITE : tint, alpha, rect, rectV1, GUI_MODE_GLYPH, 1);
    }
    this.snapToPixels(item);
    this.out.push(item);
  }

  /** Screen pixels one unit up covers at the current mvp's origin; 1 until the target's size is known. */
  private pixelsPerUnit(): number {
    const m = this.mvp;
    return this.pixelGrid ? Math.abs(m[5] / (m[15] || 1)) * 0.5 * this.pixelGrid.height : 1;
  }

  /** Move a text item's vertices (clip xy) so its first corner lands on a pixel corner. */
  private snapToPixels(item: Item): void {
    const grid = this.pixelGrid;
    if (!grid || !item.length || !(grid.width > 0) || !(grid.height > 0)) return;
    const vertices = this.staging, start = item.start, end = start + item.length;
    const x = (vertices[start] + 1) * 0.5 * grid.width, y = (1 - vertices[start + 1]) * 0.5 * grid.height;
    const dx = ((Math.round(x) - x) * 2) / grid.width, dy = (-(Math.round(y) - y) * 2) / grid.height;
    if (!dx && !dy) return;
    for (let i = start; i < end; i += GUI_VERTEX_FLOATS) {
      vertices[i] += dx;
      vertices[i + 1] += dy;
    }
  }

  /** Emit the vertex emitted `back` vertices ago once more. */
  private repeatVertex(item: Item, back: number): void {
    this.reserve();
    const out = this.staging, at = this.staged, from = at - back * GUI_VERTEX_FLOATS;
    for (let i = 0; i < GUI_VERTEX_FLOATS; i++) out[at + i] = out[from + i];
    this.staged = at + GUI_VERTEX_FLOATS;
    item.length += GUI_VERTEX_FLOATS;
  }

  /** Room for one more vertex in the staging buffer. */
  private reserve(): void {
    if (this.staged + GUI_VERTEX_FLOATS <= this.staging.length) return;
    const grown = new Float32Array(this.staging.length * 2);
    grown.set(this.staging.subarray(0, this.staged));
    this.staging = grown;
  }

  private vertex(item: Item, x: number, y: number, u: number, v: number, tint: GUIRgb, alpha: number, highlightTint: GUIRgb, highlightAlpha: number, mode: number, opacity: number): void {
    const m = this.mvp;
    const cw = m[3] * x + m[7] * y + m[15] || 1;
    this.reserve();
    let at = this.staged;
    const out = this.staging;
    out[at++] = (m[0] * x + m[4] * y + m[12]) / cw;
    out[at++] = (m[1] * x + m[5] * y + m[13]) / cw;
    out[at++] = u; out[at++] = v;
    out[at++] = tint.r; out[at++] = tint.g; out[at++] = tint.b; out[at++] = alpha;
    out[at++] = highlightTint.r; out[at++] = highlightTint.g; out[at++] = highlightTint.b; out[at++] = highlightAlpha;
    out[at++] = mode; out[at++] = opacity;
    this.staged = at;
    item.length += GUI_VERTEX_FLOATS;
  }
}

const WHITE: GUIRgb = { r: 1, g: 1, b: 1 };
const QUAD_ORDER = [0, 2, 1, 2, 3, 1] as const;
/** A sprite vertex's second colour (read during the call only). */
const _spriteExtra = { r: 0, g: 0, b: 0 };

const byDrawOrder = (a: Item, b: Item): number => a.order - b.order || a.z - b.z || a.seq - b.seq;

/** Lower-cased texture names: the GUI draws the same few every frame. */
const lowerNames = new Map<string, string>();

function textureName(ref: GUIValue<GUITextureRef | null> | undefined): string | null {
  const name = ref?.value?.name;
  if (!name) return null;
  let lower = lowerNames.get(name);
  if (lower === undefined) {
    lower = name.toLowerCase();
    if (lowerNames.size < 4096) lowerNames.set(name, lower);
  }
  return lower;
}

const PIECE_EDGE = 0, PIECE_CORNER = 1, PIECE_FILL = 2;
/** Four corner positions and four uvs. */
const PIECE_FLOATS = 16;

function packQuads(quads: ChromeWorldQuad[]): PackedQuads {
  const count = quads.length, data = new Float64Array(count * (1 + PIECE_FLOATS));
  for (let q = 0; q < count; q++) {
    const region = Number.isFinite(quads[q].region) ? quads[q].region : GUI_CHROME_REGION_EDGE;
    data[q] = region < 0.5 ? PIECE_EDGE : region < 1.5 ? PIECE_CORNER : PIECE_FILL;
    const corners = chromeWorldQuadCorners(quads[q]);
    data.set(corners.positions, count + q * PIECE_FLOATS);
    data.set(corners.uvs, count + q * PIECE_FLOATS + 8);
  }
  return { quads, data };
}
