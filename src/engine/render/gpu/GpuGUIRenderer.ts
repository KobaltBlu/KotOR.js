import { BufferUsage, ShaderStage, type PostEffect, type PostEffectTarget, type Texture } from "@gpu";
import { GUI_VERTEX_FLOATS, GpuGUIDrawList, type GUISceneNode, type GUIWorldSprites } from "@engine/render/gpu/GpuGUIDrawList";
import guiSource from "@engine/render/gpu/shaders/odysseyGui.wgsl";
import { guiEdgeNoise } from "@engine/render/gpu/GpuGUIVoid";

/**
 * The game GUI as the last final-stage post effect: menus, the HUD, dialog
 * and their text drawn over the finished frame from the GUI draw list, in
 * texture runs with alpha blending.
 */
/** Pixel scissor (x, y, w, h) for an NDC clip rectangle; full target for none, null when empty. */
export function scissorRect(clip: readonly number[] | null, width: number, height: number): [number, number, number, number] | null {
  if (!clip) return [0, 0, width, height];
  const x0 = Math.max(0, Math.floor((clip[0] + 1) * 0.5 * width));
  const x1 = Math.min(width, Math.ceil((clip[2] + 1) * 0.5 * width));
  const y0 = Math.max(0, Math.floor((1 - clip[3]) * 0.5 * height));
  const y1 = Math.min(height, Math.ceil((1 - clip[1]) * 0.5 * height));
  return x1 > x0 && y1 > y0 ? [x0, y0, x1 - x0, y1 - y0] : null;
}

/** How a run of triangles lands on what is under it. */
type GUIBlend = 'alpha' | 'additive' | 'premultiplied';

interface GUIDraw {
  /** What `group` and `blend` were made for. */
  name: string | null;
  border: Texture | null;
  highlight: Texture | GPUTexture | null;
  pixelated: boolean | undefined;
  group: GPUBindGroup;
  first: number;
  count: number;
  clip: readonly number[] | null;
  blend: GUIBlend;
}
export class GpuGUIRenderer implements PostEffect {
  readonly stage = 'final' as const;
  enabled = true;
  /** Clear the target to this colour first (offscreen GUI scenes); null draws over it. */
  clearColor: GPUColor | null = null;
  readonly list = new GpuGUIDrawList();
  /** Resolves a GUI texture by resref (null until loaded). */
  textureFor: (name: string) => Texture | null = () => null;
  /** Whether a texture draws additively (TXI `blending additive`: black adds nothing). */
  additiveFor: (texture: Texture) => boolean = () => false;
  /** Whether a texture's colour is already multiplied by its alpha (3D views). */
  premultipliedFor: (name: string) => boolean = () => false;
  private readonly layout: GPUBindGroupLayout;
  private readonly pipelineLayout: GPUPipelineLayout;
  private readonly module: GPUShaderModule;
  private readonly sampler: GPUSampler;
  /** Unfiltered, texel for pixel: the mouse cursor, as the games draw it. */
  private readonly nearestSampler: GPUSampler;
  /** Tiling noise for menu backgrounds' edges over the void, and its wrapping sampler. */
  private readonly edgeNoiseView: GPUTextureView;
  private readonly repeatSampler: GPUSampler;
  private readonly blank: GPUTexture;
  private readonly blankView: GPUTextureView;
  /** Transparent stand-in for a highlight map still loading, so it adds nothing until it arrives. */
  private readonly pending: GPUTexture;
  private readonly pendingView: GPUTextureView;
  private readonly pipelines = new Map<string, GPURenderPipeline>();
  private readonly groups = new Map<GPUTexture | Texture, Map<GPUTexture | Texture, GPUBindGroup>>();
  private readonly nearestGroups = new Map<GPUTexture | Texture, Map<GPUTexture | Texture, GPUBindGroup>>();
  private readonly views = new WeakMap<object, GPUTextureView>();
  private buffer: GPUBuffer | null = null;
  /** What `buffer` starts with: the vertices last uploaded. */
  private sent = new Float32Array(0);
  private sentCount = 0;
  /** This encode's draws, reused from frame to frame: what differs from the last encode's is found on the way. */
  private readonly draws: GUIDraw[] = [];
  /** The draws recorded once they repeat, as the HUD's do in nearly every frame; null when they last changed. */
  private bundle: GPURenderBundle | null = null;
  private bundleFormat: GPUTextureFormat | null = null;
  /** The last encode drew every batch with its own textures (none skipped or still loading). */
  complete = false;
  /** The border and highlight each batch of the last encode resolved to, in order. */
  private readonly encodedTextures: (Texture | null)[] = [];

  constructor(private readonly device: GPUDevice) {
    this.layout = device.createBindGroupLayout({
      label: 'gui',
      entries: [
        { binding: 0, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 1, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 2, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 3, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 4, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    this.edgeNoiseView = guiEdgeNoise(device).createView();
    this.repeatSampler = device.createSampler({ label: 'gui-repeat', minFilter: 'linear', magFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' });
    this.pipelineLayout = device.createPipelineLayout({ label: 'gui', bindGroupLayouts: [this.layout] });
    this.module = device.createShaderModule({ label: 'odyssey-gui', code: guiSource });
    this.sampler = device.createSampler({ label: 'gui', minFilter: 'linear', magFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.nearestSampler = device.createSampler({ label: 'gui-nearest', minFilter: 'nearest', magFilter: 'nearest', mipmapFilter: 'nearest', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.blank = device.createTexture({ label: 'gui-blank', size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: this.blank }, new Uint8Array([255, 255, 255, 255]), { bytesPerRow: 4 }, [1, 1]);
    this.blankView = this.blank.createView();
    this.pending = device.createTexture({ label: 'gui-pending', size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: this.pending }, new Uint8Array([0, 0, 0, 0]), { bytesPerRow: 4 }, [1, 1]);
    this.pendingView = this.pending.createView();
  }

  /** Build this frame's GUI from the scene tree and the GUI camera's projection × view. */
  update(root: GUISceneNode | undefined, viewProjection: ArrayLike<number>, world?: GUIWorldSprites): void {
    this.list.build(root, viewProjection, world);
  }

  encode(encoder: GPUCommandEncoder, target: Omit<PostEffectTarget, 'replace'>): void {
    const list = this.list;
    // Next frame's text lands on this target's pixels.
    const grid = list.pixelGrid;
    if (!grid || grid.width !== target.color.width || grid.height !== target.color.height) {
      list.pixelGrid = { width: target.color.width, height: target.color.height };
    }
    const clearOnly = (): void => {
      if (!this.clearColor) return;
      encoder.beginRenderPass({
        label: 'gui-clear',
        colorAttachments: [{ view: target.color.createView(), loadOp: 'clear', clearValue: this.clearColor, storeOp: 'store' }],
      }).end();
    };
    this.complete = true;
    this.encodedTextures.length = 0;
    if (!list.vertexCount) {
      clearOnly();
      return;
    }
    const draws = this.draws;
    let count = 0, clipped = false, repeated = true;
    for (const batch of list.batches) {
      const border = batch.border ? this.textureFor(batch.border) : null;
      const highlight = batch.highlight ? this.textureFor(batch.highlight) : null;
      this.encodedTextures.push(border, highlight);
      if ((batch.border && !border) || (batch.highlight && !highlight)) this.complete = false;
      // A map still loading: skip rather than draw it white; a highlight still
      // loading over a ready border adds nothing until it arrives.
      if ((batch.border && !border) || (batch.highlight && !highlight && !border)) continue;
      const highlightSlot = highlight ?? (batch.highlight ? this.pending : null);
      const { first, count: vertices, clip, pixelated } = batch;
      const draw = draws[count];
      if (!draw || draw.name !== batch.border || draw.border !== border || draw.highlight !== highlightSlot || draw.pixelated !== pixelated) {
        const blend = batch.border && this.premultipliedFor(batch.border) ? 'premultiplied' : border && this.additiveFor(border) ? 'additive' : 'alpha';
        draws[count] = { name: batch.border, border, highlight: highlightSlot, pixelated, group: this.group(border, highlightSlot, pixelated), first, count: vertices, clip, blend };
        repeated = false;
      } else {
        if (draw.first !== first || draw.count !== vertices) repeated = false;
        draw.first = first;
        draw.count = vertices;
        draw.clip = clip;
      }
      count++;
      if (clip) clipped = true;
    }
    if (draws.length !== count) {
      draws.length = count;
      repeated = false;
    }
    if (!repeated) this.bundle = null;
    if (!count) {
      clearOnly();
      return;
    }
    this.upload(list.vertices, list.vertexCount * GUI_VERTEX_FLOATS);
    const pass = encoder.beginRenderPass({
      label: 'gui',
      colorAttachments: [this.clearColor
        ? { view: target.color.createView(), loadOp: 'clear', clearValue: this.clearColor, storeOp: 'store' }
        : { view: target.color.createView(), loadOp: 'load', storeOp: 'store' }],
    });
    if (!clipped) {
      if (repeated && (this.bundle === null || this.bundleFormat !== target.format)) {
        const recorder = this.device.createRenderBundleEncoder({ label: 'gui', colorFormats: [target.format] });
        this.record(recorder, target.format);
        this.bundle = recorder.finish();
        this.bundleFormat = target.format;
      }
      if (this.bundle !== null) pass.executeBundles([this.bundle]);
      else this.record(pass, target.format);
      pass.end();
      return;
    }
    let blend: GUIBlend | null = null;
    // Scissors cannot be part of a bundle: these go to the pass each frame.
    pass.setVertexBuffer(0, this.buffer!);
    const width = target.color.width, height = target.color.height;
    let clip: readonly number[] | null = null;
    for (const draw of draws) {
      if (draw.clip !== clip) {
        clip = draw.clip;
        const rect = scissorRect(clip, width, height);
        if (!rect) { clip = null; pass.setScissorRect(0, 0, width, height); continue; }
        pass.setScissorRect(rect[0], rect[1], rect[2], rect[3]);
      }
      if (draw.blend !== blend) {
        blend = draw.blend;
        pass.setPipeline(this.pipeline(target.format, blend));
      }
      pass.setBindGroup(0, draw.group);
      pass.draw(draw.count, 1, draw.first);
    }
    pass.end();
  }

  /** Whether every batch's textures still resolve to those the last encode drew with. */
  texturesUnchanged(): boolean {
    const encoded = this.encodedTextures;
    let i = 0;
    for (const batch of this.list.batches) {
      if (i + 2 > encoded.length) return false;
      if (encoded[i++] !== (batch.border ? this.textureFor(batch.border) : null)) return false;
      if (encoded[i++] !== (batch.highlight ? this.textureFor(batch.highlight) : null)) return false;
    }
    return i === encoded.length;
  }

  dispose(): void {
    this.bundle = null;
    this.draws.length = 0;
    this.buffer?.destroy();
    this.buffer = null;
    this.sentCount = 0;
    this.blank.destroy();
    this.pending.destroy();
    this.groups.clear();
    this.nearestGroups.clear();
  }

  /** Put the first `floats` of `vertices` in the buffer, unless it starts with them. */
  private upload(vertices: Float32Array, floats: number): void {
    this.ensureBuffer(floats * 4);
    const sent = this.sent;
    let same = 0;
    if (floats <= this.sentCount) while (same < floats && sent[same] === vertices[same]) same++;
    if (same === floats) return;
    if (sent.length < floats) this.sent = new Float32Array(vertices.length);
    this.sent.set(vertices.subarray(0, floats));
    this.sentCount = floats;
    this.device.queue.writeBuffer(this.buffer!, 0, vertices.buffer, vertices.byteOffset, floats * 4);
  }

  /** Issue the draws, clips left aside. */
  private record(encoder: GPURenderPassEncoder | GPURenderBundleEncoder, format: GPUTextureFormat): void {
    let blend: GUIBlend | null = null;
    encoder.setVertexBuffer(0, this.buffer!);
    for (const draw of this.draws) {
      if (draw.blend !== blend) {
        blend = draw.blend;
        encoder.setPipeline(this.pipeline(format, blend));
      }
      encoder.setBindGroup(0, draw.group);
      encoder.draw(draw.count, 1, draw.first);
    }
  }

  private ensureBuffer(bytes: number): void {
    if (this.buffer && this.buffer.size >= bytes) return;
    this.buffer?.destroy();
    this.bundle = null;
    this.sentCount = 0;
    const size = Math.max(64 * 1024, 1 << Math.ceil(Math.log2(bytes)));
    this.buffer = this.device.createBuffer({ label: 'gui-vertices', size, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
  }

  private view(texture: Texture | null): GPUTextureView {
    if (!texture) return this.blankView;
    let view = this.views.get(texture);
    if (!view) {
      view = texture.createView({ dimension: '2d' });
      this.views.set(texture, view);
    }
    return view;
  }

  private group(border: Texture | null, highlight: Texture | GPUTexture | null, nearest = false): GPUBindGroup {
    const a = border ?? this.blank, b = highlight ?? this.blank;
    const groups = nearest ? this.nearestGroups : this.groups;
    let inner = groups.get(a);
    if (!inner) groups.set(a, inner = new Map());
    let group = inner.get(b);
    if (!group) {
      group = this.device.createBindGroup({
        label: 'gui',
        layout: this.layout,
        entries: [
          { binding: 0, resource: this.view(border) },
          { binding: 1, resource: highlight === this.pending ? this.pendingView : this.view(highlight as Texture | null) },
          { binding: 2, resource: nearest ? this.nearestSampler : this.sampler },
          { binding: 3, resource: this.edgeNoiseView },
          { binding: 4, resource: this.repeatSampler },
        ],
      });
      inner.set(b, group);
    }
    return group;
  }

  private pipeline(format: GPUTextureFormat, blend: GUIBlend): GPURenderPipeline {
    const key = blend === 'alpha' ? format : `${format}+${blend}`;
    let pipeline = this.pipelines.get(key);
    if (!pipeline) {
      const stride = GUI_VERTEX_FLOATS * 4;
      pipeline = this.device.createRenderPipeline({
        label: 'gui',
        layout: this.pipelineLayout,
        vertex: {
          module: this.module,
          entryPoint: 'vs_main',
          buffers: [{
            arrayStride: stride,
            attributes: [
              { shaderLocation: 0, offset: 0, format: 'float32x2' },
              { shaderLocation: 1, offset: 8, format: 'float32x2' },
              { shaderLocation: 2, offset: 16, format: 'float32x4' },
              { shaderLocation: 3, offset: 32, format: 'float32x4' },
              { shaderLocation: 4, offset: 48, format: 'float32x2' },
            ],
          }],
        },
        fragment: {
          module: this.module,
          entryPoint: 'fs_main',
          constants: { PREMULTIPLIED: blend === 'premultiplied' ? 1 : 0 },
          targets: [{
            format,
            blend: blend === 'additive' ? {
              color: { srcFactor: 'src-alpha', dstFactor: 'one', operation: 'add' },
              alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
            } : {
              color: { srcFactor: blend === 'premultiplied' ? 'one' : 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            },
          }],
        },
        primitive: { topology: 'triangle-list' },
      });
      this.pipelines.set(key, pipeline);
    }
    return pipeline;
  }
}
