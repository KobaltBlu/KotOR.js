import { GPUContext, Texture, TextureUsage } from "@gpu";
import { GUI_MASK_PREFIX, GUI_RENDER_TARGETS, GUI_RENDER_TARGET_PREFIX, type GuiMask, type GuiVoidSource } from "@engine/gui/GuiDrawState";
import type { GpuGuiRenderer } from "@engine/render/gpu/GpuGuiRenderer";
import { GpuGui3DView, type Gui3DViewSource } from "@engine/render/gpu/GpuGui3DView";
import { GpuGui2DView, type Gui2DViewSource } from "@engine/render/gpu/GpuGui2DView";
import { GpuGuiVoid } from "@engine/render/gpu/GpuGuiVoid";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

type GuiView = GpuGui3DView | GpuGui2DView | GpuGuiVoid;

/** Frames a view stays alive after the GUI last showed it. */
const UNSEEN_FRAMES = 600;

type TargetSource = Gui3DViewSource & Gui2DViewSource & { guiTargetKind?: string };

/**
 * The textures a GUI draw list samples besides loaded art: the views it shows
 * (the menu void, character and map views, nested 2D menus) rendered each
 * frame, and the alpha masks the game writes.
 */
export class GpuGuiTargets {
  private readonly views = new Map<string, { view: GuiView; seen: number }>();
  private readonly masks = new Map<string, { texture: Texture; revision: number }>();
  private frame = 0;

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

  /** Render what `gui`'s draw list samples this frame and drop views unseen for a while. */
  render(gui: GpuGuiRenderer, delta: number): void {
    const frame = ++this.frame;
    this.renderFor(gui, frame, delta);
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
  private renderFor(gui: GpuGuiRenderer, frame: number, delta: number): void {
    for (const batch of gui.list.batches) {
      for (const name of [batch.border, batch.highlight]) {
        if (!name) continue;
        if (name.startsWith(GUI_MASK_PREFIX)) {
          const mask = GUI_RENDER_TARGETS.get(name) as GuiMask | undefined;
          if (mask) this.syncMask(mask);
          continue;
        }
        if (!name.startsWith(GUI_RENDER_TARGET_PREFIX)) continue;
        if (this.views.get(name)?.seen === frame) continue;
        const source = GUI_RENDER_TARGETS.get(name) as TargetSource | undefined;
        if (!source?.visible) continue;
        const entry = this.entryFor(name, source);
        entry.seen = frame;
        if (entry.view instanceof GpuGuiVoid) {
          entry.view.render(source as unknown as GuiVoidSource);
        } else if (entry.view instanceof GpuGui2DView) {
          if (!entry.view.prepare(source)) continue;
          this.renderFor(entry.view.gui, frame, delta);
          entry.view.draw();
        } else {
          entry.view.render(source, delta);
        }
      }
    }
  }

  private entryFor(name: string, source: TargetSource): { view: GuiView; seen: number } {
    let entry = this.views.get(name);
    if (entry) return entry;
    const kind = source.guiTargetKind;
    const view: GuiView = kind === 'void' ? new GpuGuiVoid(this.gpu.device)
      : kind === '2d' ? new GpuGui2DView(this.gpu.device) : new GpuGui3DView(this.gpu, this.textures, GpuGui3DView.particlesFor(source, this.gpu.device));
    if (view instanceof GpuGui2DView) {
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
      if (entry.view instanceof GpuGui3DView) warming.push(entry.view.warm(source));
    }
    await Promise.all(warming);
  }

  /** Upload a mask the GUI uses when it is new or the game changed it. */
  private syncMask(mask: GuiMask): void {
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
    // Uploaded as stored; the draw list samples it with v flipped.
    const bytesPerRow = mask.width;
    const rows = mask.data.subarray(0, mask.width * mask.height);
    const padded = Math.ceil(bytesPerRow / 256) * 256;
    const upload = padded === bytesPerRow ? rows : new Uint8Array(padded * mask.height);
    if (upload !== rows) for (let y = 0; y < mask.height; y++) upload.set(rows.subarray(y * bytesPerRow, (y + 1) * bytesPerRow), y * padded);
    this.gpu.device.queue.writeTexture({ texture: entry.texture.handle }, upload, { bytesPerRow: padded }, [mask.width, mask.height]);
  }
}
