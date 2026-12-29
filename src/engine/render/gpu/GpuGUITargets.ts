import { GPUContext, Texture, TextureUsage } from "@gpu";
import { GUI_MASK_PREFIX, GUI_RENDER_TARGETS, GUI_RENDER_TARGET_PREFIX, type GUIMask, type GUIVoidSource } from "@engine/gui/GUIDrawState";
import { Color } from "@math";
import type { GpuGUIRenderer } from "@engine/render/gpu/GpuGUIRenderer";
import { GUI_VERTEX_FLOATS, type GUIBatch } from "@engine/render/gpu/GpuGUIDrawList";
import { GpuGUI3DView, type GUI3DViewSource } from "@engine/render/gpu/GpuGUI3DView";
import { GpuGUI2DView, type GUI2DViewSource } from "@engine/render/gpu/GpuGUI2DView";
import { GpuGUIVoid } from "@engine/render/gpu/GpuGUIVoid";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

type GUIView = GpuGUI3DView | GpuGUI2DView | GpuGUIVoid;

/**
 * The ambient light on models in menus: that of the area last drawn, or a
 * dim grey before any has been.
 */
export const guiAmbient = new Color(0.2, 0.2, 0.2);

/** Frames a view stays alive after the GUI last showed it. */
const UNSEEN_FRAMES = 600;

type TargetSource = GUI3DViewSource & GUI2DViewSource & { guiTargetKind?: string };

/** Render-scale steps, so a view drawn at a fractional size keeps one texture. */
const RENDER_SCALE_STEP = 0.25;
/** Most a view is supersampled over its control size. */
const MAX_RENDER_SCALE = 4;

/** Width and height in pixels a batch covers on a target of `targetWidth` x `targetHeight`. */
export function batchPixelSize(
  vertices: ArrayLike<number>, batch: Pick<GUIBatch, 'first' | 'count'>, targetWidth: number, targetHeight: number,
): { width: number; height: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let v = batch.first; v < batch.first + batch.count; v++) {
    const x = vertices[v * GUI_VERTEX_FLOATS], y = vertices[v * GUI_VERTEX_FLOATS + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  if (!(maxX > minX) || !(maxY > minY)) return { width: 0, height: 0 };
  return { width: (maxX - minX) * 0.5 * targetWidth, height: (maxY - minY) * 0.5 * targetHeight };
}

/**
 * How much larger than its control a GUI view renders so it is not stretched
 * on screen: the larger of the on-screen to control size ratios, never below
 * 1, rounded up to a step, and kept within the device's texture size.
 */
export function guiViewRenderScale(
  screenWidth: number, screenHeight: number, controlWidth: number, controlHeight: number, maxTextureSize: number,
): number {
  if (!(controlWidth > 0) || !(controlHeight > 0)) return 1;
  const ratio = Math.max(screenWidth / controlWidth, screenHeight / controlHeight);
  if (!(ratio > 1)) return 1;
  let scale = Math.min(MAX_RENDER_SCALE, Math.ceil(ratio / RENDER_SCALE_STEP - 1e-6) * RENDER_SCALE_STEP);
  const fit = maxTextureSize / Math.max(controlWidth, controlHeight);
  if (scale > fit) scale = Math.max(1, Math.floor(fit / RENDER_SCALE_STEP) * RENDER_SCALE_STEP);
  return scale;
}

const UNDERSCORE = 95;

/**
 * The textures a GUI draw list samples besides loaded art: the views it shows
 * (the menu void, character and map views, nested 2D menus) rendered each
 * frame, and the alpha masks the game writes.
 */
export class GpuGUITargets {
  private readonly views = new Map<string, { view: GUIView; seen: number }>();
  private readonly masks = new Map<string, { texture: Texture; revision: number }>();
  private frame = 0;
  /**
   * Bumped whenever a texture the GUI samples changes content (a mask
   * uploaded, a view drawn): a 2D view redraws only while it is unchanged.
   */
  private contentVersion = 0;

  /** `loadTexture` resolves any other name (a resref), null until it is in. */
  constructor(
    private readonly gpu: GPUContext,
    private readonly textures: GpuTextureCache,
    private readonly loadTexture: (name: string) => Texture | null,
  ) {}

  /** A GUI texture: a GUI view's frame, an alpha mask, or a loaded resref. */
  texture(name: string): Texture | null {
    if (name.startsWith(GUI_RENDER_TARGET_PREFIX)) return this.views.get(name)?.view.texture ?? null;
    if (name.startsWith(GUI_MASK_PREFIX)) return this.masks.get(name)?.texture ?? null;
    return this.loadTexture(name);
  }

  /** Whether a texture's colour is already multiplied by its alpha: the 3D views. */
  premultiplied(name: string): boolean {
    return this.views.get(name)?.view instanceof GpuGUI3DView;
  }

  /**
   * Render what `gui`'s draw list samples this frame and drop views unseen for
   * a while. `width` x `height` is the target the GUI draws into, which sizes
   * 3D views to the pixels they cover.
   */
  render(gui: GpuGUIRenderer, delta: number, width: number, height: number): void {
    const frame = ++this.frame;
    this.renderFor(gui, frame, delta, width, height);
    for (const [name, entry] of this.views) {
      if (frame - entry.seen < UNSEEN_FRAMES) continue;
      entry.view.dispose();
      this.views.delete(name);
    }
  }

  dispose(): void {
    for (const entry of this.views.values()) entry.view.dispose();
    this.views.clear();
    for (const mask of this.masks.values()) mask.texture.dispose();
    this.masks.clear();
  }

  /** Views first, so a nested 2D view's own targets are ready before it draws. */
  private renderFor(gui: GpuGUIRenderer, frame: number, delta: number, width: number, height: number): void {
    for (const batch of gui.list.batches) {
      for (let side = 0; side < 2; side++) {
        const name = side === 0 ? batch.border : batch.highlight;
        // Both kinds of target start with an underscore; loaded art hardly ever does.
        if (!name || name.charCodeAt(0) !== UNDERSCORE) continue;
        if (name.startsWith(GUI_MASK_PREFIX)) {
          const mask = GUI_RENDER_TARGETS.get(name) as GUIMask | undefined;
          if (mask) this.syncMask(mask);
          continue;
        }
        if (!name.startsWith(GUI_RENDER_TARGET_PREFIX)) continue;
        if (this.views.get(name)?.seen === frame) continue;
        const source = GUI_RENDER_TARGETS.get(name) as TargetSource | undefined;
        if (!source?.visible) continue;
        const entry = this.entryFor(name, source);
        entry.seen = frame;
        if (entry.view instanceof GpuGUIVoid) {
          this.contentVersion++;
          entry.view.render(source as unknown as GUIVoidSource);
        } else if (entry.view instanceof GpuGUI2DView) {
          if (!entry.view.prepare(source)) continue;
          const texture = entry.view.texture;
          this.renderFor(entry.view.gui, frame, delta, texture?.width ?? source.width, texture?.height ?? source.height);
          if (entry.view.draw(this.contentVersion)) entry.view.drewAt(++this.contentVersion);
        } else {
          const screen = batchPixelSize(gui.list.vertices, batch, width, height);
          const scale = guiViewRenderScale(screen.width, screen.height, source.width, source.height, this.gpu.capabilities.maxTextureDimension2D);
          this.contentVersion++;
          entry.view.ambient.copy(guiAmbient);
          entry.view.render(source, delta, scale);
        }
      }
    }
  }

  private entryFor(name: string, source: TargetSource): { view: GUIView; seen: number } {
    let entry = this.views.get(name);
    if (entry) return entry;
    const kind = source.guiTargetKind;
    const view: GUIView = kind === 'void' ? new GpuGUIVoid(this.gpu.device)
      : kind === '2d' ? new GpuGUI2DView(this.gpu.device) : new GpuGUI3DView(this.gpu, this.textures, GpuGUI3DView.particlesFor(source, this.gpu.device));
    if (view instanceof GpuGUI3DView) view.showBehind();
    if (view instanceof GpuGUI2DView) {
      view.gui.premultipliedFor = (texture) => this.premultiplied(texture);
      view.gui.textureFor = (texture) => this.texture(texture);
      view.gui.additiveFor = (texture) => this.textures.isAdditive(texture);
    }
    entry = { view, seen: this.frame };
    this.views.set(name, entry);
    return entry;
  }

  /**
   * Get the named 3D views ready ahead of their first draw: models built,
   * textures bound and pipelines compiled.
   */
  async warm(names: Iterable<string>): Promise<void> {
    const warming: Promise<void>[] = [];
    for (const name of names) {
      if (!name.startsWith(GUI_RENDER_TARGET_PREFIX)) continue;
      const source = GUI_RENDER_TARGETS.get(name) as TargetSource | undefined;
      if (!source?.visible) continue;
      const entry = this.entryFor(name, source);
      entry.seen = this.frame;
      if (entry.view instanceof GpuGUI3DView) warming.push(entry.view.warm(source));
    }
    await Promise.all(warming);
  }

  /** Upload a mask the GUI uses when it is new or the game changed it. */
  private syncMask(mask: GUIMask): void {
    let entry = this.masks.get(mask.name);
    if (entry && (entry.texture.width !== mask.width || entry.texture.height !== mask.height)) {
      entry.texture.dispose();
      this.masks.delete(mask.name);
      entry = undefined;
    }
    if (!entry) {
      const texture = new Texture(this.gpu.device, { label: mask.name, size: [mask.width, mask.height], format: 'r8unorm', usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
      entry = { texture, revision: Number.NaN };
      this.masks.set(mask.name, entry);
    }
    if (entry.revision === mask.revision) return;
    entry.revision = mask.revision;
    this.contentVersion++;
    // Uploaded as stored; the draw list samples it with v flipped.
    const bytesPerRow = mask.width;
    const rows = mask.data.subarray(0, mask.width * mask.height);
    const padded = Math.ceil(bytesPerRow / 256) * 256;
    const upload = padded === bytesPerRow ? rows : new Uint8Array(padded * mask.height);
    if (upload !== rows) for (let y = 0; y < mask.height; y++) upload.set(rows.subarray(y * bytesPerRow, (y + 1) * bytesPerRow), y * padded);
    this.gpu.device.queue.writeTexture({ texture: entry.texture.handle }, upload, { bytesPerRow: padded }, [mask.width, mask.height]);
  }
}
