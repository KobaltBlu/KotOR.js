import { Matrix4 } from "@math";
import { Texture, TextureUsage, ShaderStage, MOTION_FORMAT, PassCache, ViewHistory, type TwoViews, type GPUCamera, type PostEffect, type PostEffectTarget, type Renderer } from "@gpu";
import temporalSource from "@engine/render/gpu/shaders/odysseyTemporalAA.wgsl";

/** The share of each new frame in the history (lower: smoother, slower to settle). */
export const TAA_CURRENT_SHARE = 0.1;
/** A camera that moves or turns further than this in one frame has cut: the history is dropped. */
export const TAA_CUT_DISTANCE = 3;
export const TAA_CUT_TURN = 0.9;

/** Halton (2, 3) offsets in pixels within [-0.5, 0.5): the eight sub-pixel positions frames cycle through. */
export const TAA_JITTER: readonly (readonly [number, number])[] = Array.from({ length: 8 }, (_, i) => [halton(i + 1, 2) - 0.5, halton(i + 1, 3) - 0.5] as const);

function halton(index: number, base: number): number {
  let result = 0, f = 1 / base, i = index;
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

/**
 * How much the neighbour `offset` pixels away counts toward this pixel's
 * colour when the frame was drawn shifted by `jitter` pixels. The neighbour
 * holds the scene at offset - jitter from the pixel centre: weighting by that
 * distance (a Gaussian fit of Blackman-Harris) rebuilds the colour at the
 * centre, the same each frame, instead of wherever the jitter put the sample.
 */
export function taaReconstructionWeight(offset: readonly [number, number], jitter: readonly [number, number]): number {
  const dx = offset[0] - jitter[0], dy = offset[1] - jitter[1];
  return Math.exp(-2.29 * (dx * dx + dy * dy));
}

/** Whether the camera jumped between frames (a cut), from its last and current world matrices. */
export function isCameraCut(previous: Matrix4, current: Matrix4): boolean {
  const a = previous.elements, b = current.elements;
  const distance = Math.hypot(a[12] - b[12], a[13] - b[13], a[14] - b[14]);
  const facing = (a[8] * b[8] + a[9] * b[9] + a[10] * b[10]) / ((Math.hypot(a[8], a[9], a[10]) * Math.hypot(b[8], b[9], b[10])) || 1);
  return distance > TAA_CUT_DISTANCE || facing < TAA_CUT_TURN;
}

/**
 * Temporal anti-aliasing (Enhanced Graphics), the first scene post effect:
 * the renderer shifts each frame's projection by a sub-pixel offset, and
 * this blends the frame into a history reprojected through the opaque depth.
 */
export class GpuTemporalAA implements PostEffect, TwoViews {
  readonly stage = 'scene' as const;
  enabled = false;

  private readonly groupLayout: GPUBindGroupLayout;
  private readonly layout: GPUPipelineLayout;
  private readonly module: GPUShaderModule;
  private readonly sampler: GPUSampler;
  private readonly uniforms: GPUBuffer;
  private readonly data = new Float32Array(16 * 2 + 12);
  private readonly pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  private current: Texture | null = null;
  private histories: [Texture, Texture] | null = null;
  private read = 0;
  private hasHistory = false;
  private frame = 0;
  private readonly viewProjection = new Matrix4();
  private readonly inverseViewProjection = new Matrix4();
  private previousViewProjection = new Matrix4();
  private previousCamera = new Matrix4();
  private cut = true;
  private jitter: readonly [number, number] = [0, 0];
  private depthClear = 0;
  private readonly noMotion: Texture;
  /** Into the history written next (they take turns) and the scene colour. */
  private readonly drawInto = new PassCache((next, color) => ({
    label: 'temporal-aa',
    colorAttachments: [{ view: color!, loadOp: 'clear', storeOp: 'store' }, { view: next, loadOp: 'clear', storeOp: 'store' }],
  }));
  readonly views = new ViewHistory(this, () => ({
    current: null, histories: null, read: 0, hasHistory: false, frame: 0, cut: true,
    previousViewProjection: new Matrix4(), previousCamera: new Matrix4(),
  }));

  constructor(private readonly device: GPUDevice) {
    this.groupLayout = device.createBindGroupLayout({
      label: 'temporal-aa',
      entries: [
        { binding: 0, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
        { binding: 1, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 2, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
        { binding: 3, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 4, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 5, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
      ],
    });
    this.layout = device.createPipelineLayout({ label: 'temporal-aa', bindGroupLayouts: [this.groupLayout] });
    this.module = device.createShaderModule({ label: 'odyssey-temporal-aa', code: temporalSource });
    this.sampler = device.createSampler({ label: 'temporal-aa', magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.uniforms = device.createBuffer({ label: 'temporal-aa', size: this.data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    // Bound in place of the motion vectors on frames without them (the shader is told not to read it).
    this.noMotion = new Texture(device, { label: 'taa-no-motion', size: [1, 1], format: MOTION_FORMAT, usage: TextureUsage.TEXTURE_BINDING });
  }

  /**
   * Before the frame: note the camera (unshifted) and hand the renderer this
   * frame's sub-pixel offset and the depth copy; or take them back when off.
   */
  beginFrame(renderer: Renderer, camera: GPUCamera): void {
    renderer.keepSceneDepth = this.enabled;
    renderer.motionVectors = this.enabled;
    if (!this.enabled) {
      renderer.jitter = null;
      this.hasHistory = false;
      this.cut = true;
      return;
    }
    if (isCameraCut(this.previousCamera, camera.matrixWorld)) this.cut = true;
    this.previousCamera.copy(camera.matrixWorld);
    this.depthClear = camera.depthClearValue;
    this.viewProjection.copy(camera.viewProjectionMatrix);
    this.inverseViewProjection.copy(this.viewProjection).invert();
    this.jitter = TAA_JITTER[this.frame++ % TAA_JITTER.length];
    renderer.jitter = this.jitter;
  }

  /** Drop the history (area change, camera cut). */
  reset(): void {
    this.cut = true;
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    if (!target.depth) return;
    const { width, height } = target.color;
    this.ensureTargets(width, height, target.format);
    const fresh = this.cut || !this.hasHistory;
    const d = this.data;
    d.set(this.inverseViewProjection.elements, 0);
    d.set((fresh ? this.viewProjection : this.previousViewProjection).elements, 16);
    d.set([width, height, 1 / width, 1 / height, TAA_CURRENT_SHARE, fresh ? 1 : 0, this.depthClear, target.motion ? 1 : 0, this.jitter[0], this.jitter[1], 0, 0], 32);
    this.device.queue.writeBuffer(this.uniforms, 0, d);

    encoder.copyTextureToTexture({ texture: target.color.handle }, { texture: this.current!.handle }, [width, height]);
    const [a, b] = this.histories!;
    const history = this.read === 0 ? a : b;
    const next = this.read === 0 ? b : a;
    const group = this.group(this.current!, history, target.depth, target.motion ?? this.noMotion);
    const pass = encoder.beginRenderPass(this.drawInto.into(next.createView(), target.color.createView()));
    pass.setPipeline(this.pipeline(target.format));
    pass.setBindGroup(0, group);
    pass.draw(3);
    pass.end();

    this.read = 1 - this.read;
    this.hasHistory = true;
    this.cut = false;
    this.previousViewProjection.copy(this.viewProjection);
  }

  dispose(): void {
    this.current?.dispose();
    this.histories?.[0].dispose();
    this.histories?.[1].dispose();
    this.views.release();
    this.uniforms.destroy();
    this.noMotion.dispose();
    this.groups.length = 0;
  }

  /** Two per camera come back in turn: each history texture is read every other frame. */
  private readonly groups: { textures: readonly Texture[]; bound: GPUBindGroup }[] = [];

  private group(...textures: [Texture, Texture, Texture, Texture]): GPUBindGroup {
    const [current, history, depth, motion] = textures;
    for (const { textures: held, bound } of this.groups) {
      if (held[0] === current && held[1] === history && held[2] === depth && held[3] === motion) return bound;
    }
    const bound = this.device.createBindGroup({
      label: 'temporal-aa',
      layout: this.groupLayout,
      entries: [
        { binding: 0, resource: current.createView() },
        { binding: 1, resource: history.createView() },
        { binding: 2, resource: depth.createView() },
        { binding: 3, resource: this.sampler },
        { binding: 4, resource: { buffer: this.uniforms } },
        { binding: 5, resource: motion.createView() },
      ],
    });
    // Those of textures replaced since (a resize) drop out.
    if (this.groups.length >= 4) this.groups.shift();
    this.groups.push({ textures, bound });
    return bound;
  }

  private ensureTargets(width: number, height: number, format: GPUTextureFormat): void {
    if (this.current && this.current.width === width && this.current.height === height && this.current.handle.format === format) return;
    this.current?.dispose();
    this.histories?.[0].dispose();
    this.histories?.[1].dispose();
    this.current = new Texture(this.device, { label: 'taa-current', size: [width, height], format, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
    const history = (label: string) => new Texture(this.device, { label, size: [width, height], format: 'rgba16float', usage: TextureUsage.TEXTURE_BINDING | TextureUsage.RENDER_ATTACHMENT });
    this.histories = [history('taa-history-a'), history('taa-history-b')];
    this.hasHistory = false;
  }

  private pipeline(format: GPUTextureFormat): GPURenderPipeline {
    let pipeline = this.pipelines.get(format);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: 'temporal-aa',
        layout: this.layout,
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: { module: this.module, entryPoint: 'fs_main', targets: [{ format }, { format: 'rgba16float' }] },
        primitive: { topology: 'triangle-list' },
      });
      this.pipelines.set(format, pipeline);
    }
    return pipeline;
  }
}
