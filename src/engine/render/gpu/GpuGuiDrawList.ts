import { GUI_CHROME_REGION_CORNER, GUI_CHROME_REGION_EDGE, chromeWorldQuadCorners, type ChromeWorldQuad } from "@engine/gui/chromeGeometry";
import type { GuiChromeState, GuiRgb, GuiTextLayout, GuiTextState, GuiTextureRef, GuiValue } from "@engine/gui/GuiDrawState";

/** A node of the game's GUI scene tree (menus, controls, their chrome and text meshes). */
export interface GuiSceneNode {
  visible?: boolean;
  renderOrder?: number;
  matrixWorld?: { elements: ArrayLike<number> };
  material?: { visible?: boolean };
  children?: GuiSceneNode[];
  /** Chrome and text meshes carry their draw records. */
  userData?: { guiChrome?: GuiChromeSource; guiText?: GuiTextSource };
}

/** A chrome mesh's pieces and state. */
export interface GuiChromeSource {
  quads?: ChromeWorldQuad[];
  state?: GuiChromeState;
  /** Corner uvs (TL, TR, BL, BR) replacing a single piece's. */
  uvs?: ArrayLike<number>;
}

/** A text mesh's glyph layout and material state. */
export interface GuiTextSource {
  layout?: GuiTextLayout;
  material?: { visible?: boolean; uniforms?: GuiTextState };
}

/**
 * Vertex layout: clip xy, uv, border tint rgba, highlight tint rgba,
 * mode (0 border, 1 highlight where it has alpha, 2 highlight over border), opacity.
 */
export const GUI_VERTEX_FLOATS = 14;

/** A run of triangles sharing one texture pair. */
export interface GuiBatch {
  border: string | null;
  highlight: string | null;
  first: number;
  count: number;
}

interface Item {
  order: number;
  z: number;
  seq: number;
  border: string | null;
  highlight: string | null;
  /** Vertex floats (triangle list). */
  vertices: number[];
}

/**
 * Builds the GUI's frame: every visible control's chrome pieces and text
 * glyphs as clip-space triangles, in the order the GUI draws them
 * (render order, then back to front, then tree order), batched by texture.
 */
export class GpuGuiDrawList {
  vertices = new Float32Array(0);
  vertexCount = 0;
  readonly batches: GuiBatch[] = [];
  private readonly items: Item[] = [];
  private readonly pool: Item[] = [];
  private readonly mvp = new Float64Array(16);

  /**
   * @param root the GUI scene
   * @param viewProjection the GUI camera's projection × view (column-major)
   */
  build(root: GuiSceneNode | undefined, viewProjection: ArrayLike<number>): void {
    for (const item of this.items) this.pool.push(item);
    this.items.length = 0;
    this.batches.length = 0;
    this.vertexCount = 0;
    if (!root || root.visible === false) return;
    let seq = 0;
    const visit = (node: GuiSceneNode): void => {
      if (node.visible === false) return;
      const data = node.userData;
      if (data?.guiChrome) this.emitChrome(node, data.guiChrome, viewProjection, seq++);
      else if (data?.guiText) this.emitText(node, data.guiText, viewProjection, seq++);
      for (const child of node.children ?? []) visit(child);
    };
    visit(root);
    const items = this.items;
    items.sort((a, b) => a.order - b.order || a.z - b.z || a.seq - b.seq);
    let floats = 0;
    for (const item of items) floats += item.vertices.length;
    if (this.vertices.length < floats) this.vertices = new Float32Array(Math.max(floats, this.vertices.length * 2, 1024));
    let offset = 0;
    let batch: GuiBatch | null = null;
    for (const item of items) {
      this.vertices.set(item.vertices, offset);
      const first = offset / GUI_VERTEX_FLOATS;
      const count = item.vertices.length / GUI_VERTEX_FLOATS;
      offset += item.vertices.length;
      if (batch && batch.border === item.border && batch.highlight === item.highlight) {
        batch.count += count;
      } else {
        batch = { border: item.border, highlight: item.highlight, first, count };
        this.batches.push(batch);
      }
    }
    this.vertexCount = offset / GUI_VERTEX_FLOATS;
  }

  private item(order: number, z: number, seq: number, border: string | null, highlight: string | null): Item {
    const item = this.pool.pop() ?? { order: 0, z: 0, seq: 0, border: null, highlight: null, vertices: [] };
    item.order = order; item.z = z; item.seq = seq; item.border = border; item.highlight = highlight;
    item.vertices.length = 0;
    return item;
  }

  /** mvp = viewProjection × the mesh's world matrix; false when the mesh has none. */
  private prepare(node: GuiSceneNode, viewProjection: ArrayLike<number>): boolean {
    const w = node.matrixWorld?.elements;
    if (!w) return false;
    const p = viewProjection, m = this.mvp;
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        m[c * 4 + r] = p[r] * w[c * 4] + p[4 + r] * w[c * 4 + 1] + p[8 + r] * w[c * 4 + 2] + p[12 + r] * w[c * 4 + 3];
      }
    }
    return true;
  }

  private emitChrome(node: GuiSceneNode, chrome: GuiChromeSource, viewProjection: ArrayLike<number>, seq: number): void {
    const s = chrome.state, quads = chrome.quads;
    if (!s || !quads?.length || node.material?.visible === false) return;
    if (!this.prepare(node, viewProjection)) return;
    const order = node.renderOrder ?? 0, z = node.matrixWorld!.elements[14];
    const mode = s.hovered.value < 0.5 ? 0 : s.hoverMode.value < 0.5 ? 1 : 2;
    const opacity = s.opacity.value;
    for (const quad of quads) {
      const region = Number.isFinite(quad.region) ? quad.region : GUI_CHROME_REGION_EDGE;
      const frame = region < 1.5;
      if (frame ? s.enableFrame.value < 0.5 : s.enableFill.value < 0.5) continue;
      const maps = chromeMaps(s, region);
      const border = maps.has.value > 0.5 ? textureName(maps.map) : null;
      const highlight = mode !== 0 && maps.hasHighlight.value > 0.5 ? textureName(maps.highlightMap) : null;
      if (!border && !highlight) continue;
      const alpha = frame ? s.edgeOpacity.value : s.fillOpacity.value;
      const tint = frame ? s.diffuse.value : s.fillDiffuse.value;
      const highlightTint = frame ? s.highlightDiffuse.value : s.fillDiffuse.value;
      const item = this.item(order, z, seq, border, highlight);
      const corners = chromeWorldQuadCorners(quad);
      const positions = corners.positions;
      const uvs = quads.length === 1 && chrome.uvs ? chrome.uvs : corners.uvs;
      const flip = !frame && s.fillFlipY.value > 0.5;
      // Corners 0 TL, 1 TR, 2 BL, 3 BR: triangles (0,2,1) (2,3,1) as the chrome mesh.
      for (const v of QUAD_ORDER) {
        this.vertex(item, positions[v * 2], positions[v * 2 + 1], uvs[v * 2], flip ? 1 - uvs[v * 2 + 1] : uvs[v * 2 + 1],
          tint, border ? alpha : 0, highlightTint, highlight ? alpha : 0, mode, opacity);
      }
      this.items.push(item);
    }
  }

  private emitText(node: GuiSceneNode, text: GuiTextSource, viewProjection: ArrayLike<number>, seq: number): void {
    const layout = text.layout, uniforms = text.material?.uniforms;
    if (!layout?.indices.length || !uniforms || text.material?.visible === false) return;
    const font = textureName(uniforms.map);
    if (!font || !this.prepare(node, viewProjection)) return;
    const item = this.item(node.renderOrder ?? 0, node.matrixWorld!.elements[14], seq, font, null);
    const { positions, uvs, indices } = layout;
    const tint = uniforms.diffuse.value, alpha = uniforms.opacity.value;
    for (let i = 0; i < indices.length; i++) {
      const v = indices[i];
      this.vertex(item, positions[v * 2], positions[v * 2 + 1], uvs[v * 2], uvs[v * 2 + 1], tint, alpha, tint, 0, 0, 1);
    }
    this.items.push(item);
  }

  private vertex(item: Item, x: number, y: number, u: number, v: number, tint: GuiRgb, alpha: number, highlightTint: GuiRgb, highlightAlpha: number, mode: number, opacity: number): void {
    const m = this.mvp;
    const cw = m[3] * x + m[7] * y + m[15] || 1;
    item.vertices.push(
      (m[0] * x + m[4] * y + m[12]) / cw, (m[1] * x + m[5] * y + m[13]) / cw,
      u, v,
      tint.r, tint.g, tint.b, alpha,
      highlightTint.r, highlightTint.g, highlightTint.b, highlightAlpha,
      mode, opacity,
    );
  }
}

const QUAD_ORDER = [0, 2, 1, 2, 3, 1] as const;

function textureName(ref: GuiValue<GuiTextureRef | null> | undefined): string | null {
  const name = ref?.value?.name;
  return name ? name.toLowerCase() : null;
}

function chromeMaps(s: GuiChromeState, region: number) {
  if (region < 0.5 || region === GUI_CHROME_REGION_EDGE) return { map: s.edgeMap, has: s.hasEdgeMap, highlightMap: s.highlightEdgeMap, hasHighlight: s.hasHighlightEdgeMap };
  if (region < 1.5 || region === GUI_CHROME_REGION_CORNER) return { map: s.cornerMap, has: s.hasCornerMap, highlightMap: s.highlightCornerMap, hasHighlight: s.hasHighlightCornerMap };
  return { map: s.fillMap, has: s.hasFillMap, highlightMap: s.highlightFillMap, hasHighlight: s.hasHighlightFillMap };
}
