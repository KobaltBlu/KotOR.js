import { BufferUsage, ShaderStage, TextureUsage, type PostEffect, type PostEffectTarget } from "@gpu";
import { aspectMaskSafeHalf } from "@engine/render/gpu/GpuAspectMask";
import pictureLayersSource from "@engine/render/gpu/shaders/odysseyPictureLayers.wgsl";
import pictureSpritesSource from "@engine/render/gpu/shaders/odysseyPictureSprites.wgsl";

/** A drawing, one pixel of it to one of the picture; `pad` is the room around it that placing leaves out (a shadow). */
export interface Sprite { canvas: OffscreenCanvas; pad: number; /** Its lines of words, to show them letter by letter. */ lines?: SpriteLine[] }

/** A line of words in a drawing: its rows, and where each letter ends, in pixels. */
export interface SpriteLine { top: number; bottom: number; ends: number[] }

/** How a drawing is moved from its place. */
export interface SpriteMotion {
  /** Its size, about its middle. */
  scale: number;
  /** From -1, wholly off the left side of the picture, to 1, off the right. */
  slide: number;
  /** Parts of the picture's width and height, right and down. */
  shift: [number, number];
  /** How much of its words is there, letter by letter. */
  shown: number;
  /** How far it is uncovered, and covered again, each from the left or the right. */
  wipe: { in: number; inRight: boolean; out: number; outRight: boolean };
  /** Pixels of the drawing to one of the picture. */
  density: number;
}

export interface SpriteLayer {
  kind: 'sprite';
  /** Says what `draw` draws: it runs once for each key and picture size. */
  key: string;
  /** Null when it cannot be drawn yet; it is asked again next frame. */
  draw: (width: number, height: number) => Sprite | null;
  /** Where it goes, from the left and the top (0 to 1). */
  anchor: readonly [number, number];
  /** Room to the edges it is placed at, as a part of the picture's height. */
  margin: number;
  /** Moved from there, as parts of the picture's width and height. */
  offset: readonly [number, number];
  opacity: number;
  /** Placed in a centred frame of this shape instead of the whole picture. */
  frame?: number;
  motion?: SpriteMotion;
}

/** One thing a machinima sequence lays over the frame. Bars leave a centred frame of `aspect` clear; guides are the lines titles are kept inside of. */
export type PictureLayer =
  | { kind: 'bars'; aspect: number }
  | { kind: 'solid'; color: readonly [number, number, number]; opacity: number }
  | { kind: 'guides' }
  | SpriteLayer;

/** Numbers per rectangle: left, bottom, right, top (NDC), then red, green, blue, alpha. */
const RECT_FLOATS = 8;
/** Then, for drawings: the part of it drawn (left, top, right, bottom, 0 to 1), and its wipe. */
const INSTANCE_FLOATS = 16;
const ALL_OF_IT = [0, 0, 1, 1];
/** How soft the edge of a wipe is, as a part of the drawing's width. */
const WIPE_SOFT = 0.08;
/** How much of the picture is safe for what matters, and for titles. */
const SAFE_AREAS = [0.93, 0.9];
/** Drawings not used for this many frames are let go. */
const KEEP_FRAMES = 120;

/** The rectangles that draw `layers` on a picture of this size, in order (sprites are drawn apart). */
export function pictureLayerRects(layers: readonly PictureLayer[], width: number, height: number): number[] {
  const out: number[] = [];
  for (const layer of layers) {
    if (layer.kind === 'sprite') continue;
    if (layer.kind === 'solid') {
      if (layer.opacity > 0) out.push(-1, -1, 1, 1, ...layer.color, Math.min(1, layer.opacity));
      continue;
    }
    if (layer.kind === 'guides') {
      const line = Math.max(1, Math.round(height / 1080));
      const x = (2 * line) / width, y = (2 * line) / height;
      for (const s of SAFE_AREAS) {
        for (const rect of [[-s, s - y, s, s], [-s, -s, s, -s + y], [-s, -s + y, -s + x, s - y], [s - x, -s + y, s, s - y]]) out.push(...rect, 1, 1, 1, 0.45);
      }
      continue;
    }
    const safe = aspectMaskSafeHalf(width, height, layer.aspect);
    if (safe.x < 1 - 1e-6) out.push(-1, -1, -safe.x, 1, 0, 0, 0, 1, safe.x, -1, 1, 1, 0, 0, 0, 1);
    else if (safe.y < 1 - 1e-6) out.push(-1, -1, 1, -safe.y, 0, 0, 0, 1, -1, safe.y, 1, 1, 0, 0, 0, 1);
  }
  return out;
}

/** Where a sprite goes on a picture of this size (NDC: left, bottom, right, top), on whole pixels so that it stays sharp unless it moves. */
export function spriteRect(
  layer: Pick<SpriteLayer, 'anchor' | 'margin' | 'offset' | 'frame' | 'motion'>, sprite: { width: number; height: number; pad: number }, width: number, height: number,
): [number, number, number, number] {
  const half = layer.frame === undefined ? { x: 1, y: 1 } : aspectMaskSafeHalf(width, height, layer.frame);
  const margin = layer.margin * height;
  const { motion } = layer;
  const density = motion?.density ?? 1;
  const pad = sprite.pad / density, own = { x: sprite.width / density, y: sprite.height / density };
  const still = !motion || (motion.scale === 1 && !motion.slide && !motion.shift[0] && !motion.shift[1]);
  /** The sprite's first pixel along one side. */
  const along = (anchor: number, size: number, part: number, own: number, moved: number) => {
    const inner = own - pad * 2;
    const from = (size * (1 - part)) / 2;
    // The margin only counts on the edges it is placed at.
    return Math.round(from + (size * part - inner) * anchor + margin * (1 - 2 * anchor) + moved * size - pad);
  };
  let left = along(layer.anchor[0], width, half.x, own.x, layer.offset[0]);
  let top = along(layer.anchor[1], height, half.y, own.y, layer.offset[1]);
  let size = own;
  if (!still) {
    const { scale, slide, shift } = motion!;
    size = { x: own.x * scale, y: own.y * scale };
    left += (own.x - size.x) / 2 + shift[0] * width;
    top += (own.y - size.y) / 2 + shift[1] * height;
    // As far as it takes for the last of it to be off the picture.
    left += slide > 0 ? slide * (width - left) : slide * (left + size.x);
  }
  return [(2 * left) / width - 1, 1 - (2 * (top + size.y)) / height, (2 * (left + size.x)) / width - 1, 1 - (2 * top) / height];
}

/** The parts of a drawing that show `shown` of its words, letter by letter: a part of each line (left, top, right, bottom, 0 to 1). */
export function typedParts(lines: readonly SpriteLine[], shown: number, width: number, height: number): number[][] {
  const letters = lines.reduce((sum, line) => sum + line.ends.length, 0);
  let left = Math.floor(Math.max(0, Math.min(1, shown)) * letters + 1e-6);
  const parts: number[][] = [];
  lines.forEach((line, i) => {
    if (left <= 0) return;
    // The room around the words goes with the lines at its edges.
    const top = i === 0 ? 0 : line.top / height, bottom = i === lines.length - 1 ? 1 : line.bottom / height;
    parts.push([0, top, left >= line.ends.length ? 1 : line.ends[left - 1] / width, bottom]);
    left -= line.ends.length;
  });
  return parts;
}

/** The numbers that draw a sprite: one rectangle, or one for each line while it is typed. */
export function spriteInstances(layer: SpriteLayer, sprite: { width: number; height: number; pad: number; lines?: readonly SpriteLine[] }, width: number, height: number): number[] {
  const [l, b, r, t] = spriteRect(layer, sprite, width, height);
  const { motion } = layer;
  const parts = motion && motion.shown < 1 && sprite.lines ? typedParts(sprite.lines, motion.shown, sprite.width, sprite.height) : [ALL_OF_IT];
  const wipe = motion?.wipe;
  const edge = (u: number) => u * (1 + WIPE_SOFT);
  const wiped = wipe ? [edge(wipe.in), edge(wipe.out), (wipe.inRight ? 1 : 0) + (wipe.outRight ? 2 : 0), WIPE_SOFT] : [1 + WIPE_SOFT, 0, 0, WIPE_SOFT];
  return parts.flatMap(([u0, v0, u1, v1]) => [
    l + (r - l) * u0, t + (b - t) * v1, l + (r - l) * u1, t + (b - t) * v0,
    1, 1, 1, Math.min(1, layer.opacity), u0, v0, u1, v1, ...wiped,
  ]);
}

interface SpriteTexture { texture: GPUTexture; group: GPUBindGroup; width: number; height: number; pad: number; lines?: SpriteLine[]; used: number }

/**
 * What a machinima sequence lays over the picture, as the last final-stage
 * post effect: over the game's HUD and movies, so a fade takes everything
 * with it. Set `layers` every frame; nothing runs without any.
 */
export class GpuPictureLayers implements PostEffect {
  readonly stage = 'final' as const;
  layers: readonly PictureLayer[] = [];
  private readonly spriteLayout: GPUBindGroupLayout;
  private readonly sampler: GPUSampler;
  private readonly flat: { layout: GPUPipelineLayout; module: GPUShaderModule };
  private readonly drawn: { layout: GPUPipelineLayout; module: GPUShaderModule };
  private readonly sprites = new Map<string, SpriteTexture>();
  private frame = 0;
  private rects: GPUBuffer | null = null;
  private readonly pipelines = new Map<string, GPURenderPipeline>();

  constructor(private readonly device: GPUDevice) {
    this.spriteLayout = device.createBindGroupLayout({
      label: 'picture-sprites',
      entries: [
        { binding: 0, visibility: ShaderStage.FRAGMENT, texture: {} },
        { binding: 1, visibility: ShaderStage.FRAGMENT, sampler: {} },
      ],
    });
    this.sampler = device.createSampler({ label: 'picture-sprites', magFilter: 'linear', minFilter: 'linear' });
    this.flat = {
      layout: device.createPipelineLayout({ label: 'picture-layers', bindGroupLayouts: [] }),
      module: device.createShaderModule({ label: 'odyssey-picture-layers', code: pictureLayersSource }),
    };
    this.drawn = {
      layout: device.createPipelineLayout({ label: 'picture-sprites', bindGroupLayouts: [this.spriteLayout] }),
      module: device.createShaderModule({ label: 'odyssey-picture-sprites', code: pictureSpritesSource }),
    };
  }

  get enabled(): boolean {
    // Once more after the last layer goes, to let its drawings go too.
    return this.layers.length > 0 || this.sprites.size > 0;
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    const { width, height } = target.color;
    this.frame++;
    const rects: number[] = [];
    const draws: Array<{ sprite: SpriteTexture | null; first: number; count: number }> = [];
    for (const layer of this.layers) {
      const first = rects.length / INSTANCE_FLOATS;
      let sprite: SpriteTexture | null = null;
      if (layer.kind === 'sprite') {
        sprite = layer.opacity > 0 ? this.sprite(layer, width, height) : null;
        if (!sprite) continue;
        rects.push(...spriteInstances(layer, sprite, width, height));
      } else {
        const flat = pictureLayerRects([layer], width, height);
        for (let i = 0; i < flat.length; i += RECT_FLOATS) rects.push(...flat.slice(i, i + RECT_FLOATS), ...ALL_OF_IT, 0, 0, 0, 0);
      }
      const count = rects.length / INSTANCE_FLOATS - first;
      if (count) draws.push({ sprite, first, count });
    }
    for (const [key, sprite] of this.sprites) {
      if (this.layers.length && this.frame - sprite.used < KEEP_FRAMES) continue;
      sprite.texture.destroy();
      this.sprites.delete(key);
    }
    if (!draws.length) return;
    const data = new Float32Array(rects);
    if (!this.rects || this.rects.size < data.byteLength) {
      this.rects?.destroy();
      this.rects = this.device.createBuffer({ label: 'picture-layers', size: Math.max(512, data.byteLength * 2), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    }
    this.device.queue.writeBuffer(this.rects, 0, data);
    const pass = encoder.beginRenderPass({
      label: 'picture-layers',
      colorAttachments: [{ view: target.color.createView(), loadOp: 'load', storeOp: 'store' }],
    });
    pass.setVertexBuffer(0, this.rects);
    for (const { sprite, first, count } of draws) {
      pass.setPipeline(this.pipeline(target.format, !!sprite));
      if (sprite) pass.setBindGroup(0, sprite.group);
      pass.draw(4, count, 0, first);
    }
    pass.end();
  }

  dispose(): void {
    this.rects?.destroy();
    for (const sprite of this.sprites.values()) sprite.texture.destroy();
    this.sprites.clear();
  }

  /** The texture of a drawing at this picture size, drawn when it is new. */
  private sprite(layer: SpriteLayer, width: number, height: number): SpriteTexture | null {
    const key = `${width}x${height} ${layer.key}`;
    let entry = this.sprites.get(key);
    if (!entry) {
      const drawn = layer.draw(width, height);
      if (!drawn) return null;
      const size = { width: drawn.canvas.width, height: drawn.canvas.height };
      const texture = this.device.createTexture({
        label: 'picture-sprite', size, format: 'rgba8unorm',
        usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST | TextureUsage.RENDER_ATTACHMENT,
      });
      this.device.queue.copyExternalImageToTexture({ source: drawn.canvas }, { texture, premultipliedAlpha: true }, size);
      const group = this.device.createBindGroup({
        label: 'picture-sprite', layout: this.spriteLayout,
        entries: [{ binding: 0, resource: texture.createView() }, { binding: 1, resource: this.sampler }],
      });
      this.sprites.set(key, entry = { texture, group, ...size, pad: drawn.pad, lines: drawn.lines, used: this.frame });
    }
    entry.used = this.frame;
    return entry;
  }

  private pipeline(format: GPUTextureFormat, sprite: boolean): GPURenderPipeline {
    const key = `${format} ${sprite}`;
    let pipeline = this.pipelines.get(key);
    if (!pipeline) {
      const { layout, module } = sprite ? this.drawn : this.flat;
      pipeline = this.device.createRenderPipeline({
        label: sprite ? 'picture-sprites' : 'picture-layers',
        layout,
        vertex: {
          module, entryPoint: 'vs_main',
          buffers: [{
            arrayStride: INSTANCE_FLOATS * 4, stepMode: 'instance',
            attributes: (sprite ? [0, 1, 2, 3] : [0, 1]).map((at) => ({ shaderLocation: at, offset: at * 16, format: 'float32x4' as const })),
          }],
        },
        fragment: {
          module, entryPoint: 'fs_main',
          targets: [{
            format,
            blend: {
              color: { srcFactor: sprite ? 'one' : 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
            },
          }],
        },
        primitive: { topology: 'triangle-strip' },
      });
      this.pipelines.set(key, pipeline);
    }
    return pipeline;
  }
}
