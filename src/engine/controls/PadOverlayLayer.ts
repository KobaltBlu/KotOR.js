import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import type { PadButton, PadFamily } from "@engine/controls/gamepad-glyphs";
import { padGlyphTexture } from "@engine/controls/padGlyphArt";
import type { GuiRgb, GuiSolidQuad, GuiSprite, GuiTextLayout } from "@engine/gui/GuiDrawState";
import { GUIFont } from "@engine/gui/GUIFont";
import { GuiGroup, GuiNode } from "@engine/gui/GuiNode";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import { TextureLoader } from "@engine/loaders/TextureLoader";
import { GameState } from "@engine/runtime/GameState";

/**
 * A layer of the game's GUI scene for pad overlays (button prompts, button
 * symbols on menu controls, the quick menu). Each frame the owner calls
 * {@link begin}, draws rectangles, symbols and text in GUI pixels from the
 * top-left of the view, then {@link end}. Everything renders through the
 * GUI pass in the game canvas, above the menus.
 *
 * @file PadOverlayLayer.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Default font for overlay text (both games ship it). */
export const PAD_OVERLAY_FONT = 'dialogfont16x16';

/** Above every menu layer, below the screen fade. */
export const PAD_OVERLAY_RENDER_ORDER = 99980;

const WHITE: GuiRgb = { r: 1, g: 1, b: 1 };

const TEXT_ALIGN = GUIControlAlignment.HorizontalLeft | GUIControlAlignment.VerticalTop;

const fontPromises = new Map<string, Promise<GUIFont | undefined>>();
const loadedFonts = new Map<string, GUIFont>();

/** A GUI font by texture name, once loaded (loading starts on first call). */
export function overlayFont(name: string): GUIFont | undefined {
  const loaded = loadedFonts.get(name);
  if(loaded) return loaded;
  if(!fontPromises.has(name)){
    fontPromises.set(name, TextureLoader.Load(name).then((texture) => {
      if(!texture) return undefined;
      const font = new GUIFont(texture);
      loadedFonts.set(name, font);
      return font;
    }).catch((): undefined => undefined));
  }
  return undefined;
}

/** The pad overlay font, once loaded (loading starts on first call). */
export function padOverlayFont(): GUIFont | undefined {
  return overlayFont(PAD_OVERLAY_FONT);
}

interface TextEntry {
  node: GuiNode;
  source: {
    layout: GuiTextLayout;
    material: { visible: boolean; uniforms: { map: { value: { name: string } }; diffuse: { value: GuiRgb }; opacity: { value: number } } };
  };
  text: string;
  minX: number; minY: number; maxX: number; maxY: number;
}

interface QuadEntry {
  node: GuiNode;
  solid: GuiSolidQuad;
}

interface SpriteEntry {
  node: GuiNode;
  sprite: GuiSprite;
}

/** Text size and bounds of a laid-out string, in font pixels. */
export interface PadTextMetrics {
  width: number;
  height: number;
}

export class PadOverlayLayer {
  readonly root = new GuiGroup();
  private quads: QuadEntry[] = [];
  private sprites: SpriteEntry[] = [];
  private texts: TextEntry[] = [];
  private quadCount = 0;
  private spriteCount = 0;
  private textCount = 0;
  private order = PAD_OVERLAY_RENDER_ORDER;
  /** Each draw sits just above the one before it. */
  private z = 0;

  /** Texture name of the font text is drawn in. */
  readonly fontName: string;

  constructor(order: number = PAD_OVERLAY_RENDER_ORDER, fontName: string = PAD_OVERLAY_FONT){
    this.order = order;
    this.fontName = fontName;
    this.root.visible = false;
  }

  /** GUI view size in pixels. */
  get viewWidth(): number { return GameState.ResolutionManager?.getViewportWidth?.() || 0; }
  get viewHeight(): number { return GameState.ResolutionManager?.getViewportHeight?.() || 0; }

  /** Start a frame's drawing. */
  begin(){
    const scene = GameState.scene_gui;
    if(scene && this.root.parent !== scene) scene.add(this.root);
    this.quadCount = this.spriteCount = this.textCount = 0;
    this.z = 0;
  }

  /** Finish the frame: hide anything not drawn this time. */
  end(){
    for(let i = this.quadCount; i < this.quads.length; i++) this.quads[i].node.visible = false;
    for(let i = this.spriteCount; i < this.sprites.length; i++) this.sprites[i].node.visible = false;
    for(let i = this.textCount; i < this.texts.length; i++) this.texts[i].node.visible = false;
    this.root.visible = this.quadCount + this.spriteCount + this.textCount > 0;
  }

  /** Hide the layer until the next {@link begin}. */
  hide(){
    this.root.visible = false;
  }

  /** A filled (or `outline`-thick) rectangle. */
  rect(x: number, y: number, w: number, h: number, color: GuiRgb, opacity: number, outline?: number){
    if(!(w > 0) || !(h > 0)) return;
    let entry = this.quads[this.quadCount];
    if(!entry){
      const node = new GuiNode();
      const solid: GuiSolidQuad = { color: { r: 0, g: 0, b: 0 }, opacity: 1, minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5 };
      node.userData.guiSolid = solid;
      this.root.add(node);
      entry = { node, solid };
      this.quads.push(entry);
    }
    this.quadCount++;
    entry.solid.color = { r: color.r, g: color.g, b: color.b };
    entry.solid.opacity = opacity;
    entry.solid.outline = outline;
    this.place(entry.node, x + w / 2, y + h / 2, w, h);
  }

  /** A pad button symbol in a `size` square. False while its art is still painting. */
  glyph(button: PadButton, family: PadFamily, x: number, y: number, size: number, opacity = 1): boolean {
    const texture = padGlyphTexture(button, family);
    if(!texture) return false;
    this.sprite(texture, x, y, size, size, WHITE, opacity);
    return true;
  }

  /** A textured `w` × `h` rectangle, tinted by `color`. */
  sprite(texture: string, x: number, y: number, w: number, h: number, color: GuiRgb = WHITE, opacity = 1){
    if(!(w > 0) || !(h > 0)) return;
    let entry = this.sprites[this.spriteCount];
    if(!entry){
      const node = new GuiNode();
      const sprite: GuiSprite = { texture: null, color: { r: 1, g: 1, b: 1 }, opacity: 1, minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5 };
      node.userData.guiSprite = sprite;
      this.root.add(node);
      entry = { node, sprite };
      this.sprites.push(entry);
    }
    this.spriteCount++;
    entry.sprite.texture = texture;
    entry.sprite.color = { r: color.r, g: color.g, b: color.b };
    entry.sprite.opacity = opacity;
    this.place(entry.node, x + w / 2, y + h / 2, w, h);
  }

  /** `text` centred on (`centerX`, `centerY`). Returns its width. */
  textCentered(text: string, centerX: number, centerY: number, color: GuiRgb, opacity = 1): number {
    const width = this.measure(text).width;
    return this.text(text, centerX - width / 2, centerY, color, opacity);
  }

  /** Size of `text` in the overlay font; zero until the font has loaded. */
  measure(text: string): PadTextMetrics {
    const font = overlayFont(this.fontName);
    if(!font || !text) return { width: 0, height: font?.height || 0 };
    const layout = font.buildGeometry(null, text, TEXT_ALIGN);
    const b = layoutBounds(layout);
    return { width: b.maxX - b.minX, height: Math.max(font.height || 0, b.maxY - b.minY) };
  }

  /**
   * `text` with its left edge at `x`, centred on `centerY`. Returns its
   * width (0 until the font has loaded).
   */
  text(text: string, x: number, centerY: number, color: GuiRgb, opacity = 1): number {
    const font = overlayFont(this.fontName);
    if(!font || !text) return 0;
    let entry = this.texts[this.textCount];
    if(!entry){
      const node = new GuiNode();
      const source: TextEntry['source'] = {
        layout: { positions: new Float32Array(0), uvs: new Float32Array(0), indices: new Uint16Array(0) },
        material: { visible: true, uniforms: { map: { value: { name: this.fontName } }, diffuse: { value: { r: 1, g: 1, b: 1 } }, opacity: { value: 1 } } },
      };
      node.userData.guiText = source;
      this.root.add(node);
      entry = { node, source, text: '\u0000', minX: 0, minY: 0, maxX: 0, maxY: 0 };
      this.texts.push(entry);
    }
    this.textCount++;
    if(entry.text !== text){
      entry.text = text;
      entry.source.layout = font.buildGeometry(null, text, TEXT_ALIGN);
      Object.assign(entry, layoutBounds(entry.source.layout));
    }
    entry.source.material.uniforms.diffuse.value = { r: color.r, g: color.g, b: color.b };
    entry.source.material.uniforms.opacity.value = opacity;
    // Glyph positions are y-up from the text origin; place the box's left and middle.
    const node = entry.node;
    node.visible = true;
    node.renderOrder = this.order;
    const gx = x - entry.minX - this.viewWidth / 2;
    const gy = this.viewHeight / 2 - centerY - (entry.minY + entry.maxY) / 2;
    const z = this.nextZ();
    if(node.position.x !== gx || node.position.y !== gy || node.position.z !== z || node.scale.x !== 1){
      node.position.set(gx, gy, z);
      node.scale.set(1, 1, 1);
      commitGuiTransform(node);
    }
    return entry.maxX - entry.minX;
  }

  /** Centre a unit-square node at (cx, cy) top-left GUI pixels, `w` × `h` big. */
  private place(node: GuiNode, cx: number, cy: number, w: number, h: number){
    node.visible = true;
    node.renderOrder = this.order;
    const gx = cx - this.viewWidth / 2;
    const gy = this.viewHeight / 2 - cy;
    const z = this.nextZ();
    if(node.position.x !== gx || node.position.y !== gy || node.position.z !== z || node.scale.x !== w || node.scale.y !== h){
      node.position.set(gx, gy, z);
      node.scale.set(w, h, 1);
      commitGuiTransform(node);
    }
  }

  private nextZ(): number {
    this.z += 0.01;
    return this.z;
  }
}

function layoutBounds(layout: GuiTextLayout){
  const p = layout.positions;
  if(p.length < 2) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for(let i = 0; i < p.length; i += 2){
    if(p[i] < minX) minX = p[i];
    if(p[i] > maxX) maxX = p[i];
    if(p[i + 1] < minY) minY = p[i + 1];
    if(p[i + 1] > maxY) maxY = p[i + 1];
  }
  return { minX, minY, maxX, maxY };
}
