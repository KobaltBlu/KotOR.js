import { ShaderStage, TextureUsage, Texture, type PostEffect, type PostEffectTarget } from "@gpu";
import { movieRowScales, type MovieFrame } from "@engine/video/MovieFrame";
import { GpuTextureUpscaler, TextureUpscaleMode, type UpscaleNetwork } from "@engine/render/gpu/GpuTextureUpscaler";
import movieSource from "@engine/render/gpu/shaders/odysseyMovie.wgsl";

/** Luma sharpening applied to movie frames. */
const MOVIE_SHARPNESS = 0.35;

/** NDC half-size of a picture fitted inside the target at its own aspect. */
export function movieRect(width: number, height: number, targetWidth: number, targetHeight: number): [number, number] {
  const picture = width / Math.max(height, 1), target = targetWidth / Math.max(targetHeight, 1);
  return picture >= target ? [1, target / picture] : [picture / target, 1];
}

const BLACK: GPUColor = { r: 0, g: 0, b: 0, a: 1 };

/** Draws an upscaled movie picture centred at its aspect. */
const PICTURE_WGSL = /* wgsl */`
@group(0) @binding(0) var<uniform> rect: vec4f;
@group(0) @binding(1) var picture: texture_2d<f32>;
@group(0) @binding(2) var pictureSampler: sampler;

struct VsOut {
  @builtin(position) position: vec4f,
  @location(0) uv: vec2f,
};

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VsOut {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, -1.0),
  );
  let c = corners[index];
  var out: VsOut;
  out.position = vec4f(c * rect.xy, 0.0, 1.0);
  out.uv = vec2f(c.x * 0.5 + 0.5, 0.5 - c.y * 0.5);
  return out;
}

@fragment
fn fs(in: VsOut) -> @location(0) vec4f {
  return vec4f(clamp(textureSample(picture, pictureSampler, in.uv).rgb, vec3f(0.0), vec3f(1.0)), 1.0);
}
`;

/**
 * The movie as the last final-stage effect: the frame's planes uploaded when
 * they change and converted to colour, centred over black. With AI Movie
 * Upscaling on, each new frame is converted to colour at its own size, doubled
 * by an Anime4K network, and that picture is drawn instead.
 */
export class GpuMovie implements PostEffect {
  readonly stage = 'final' as const;
  enabled = false;
  /** AI Movie Upscaling; takes effect from the next frame drawn. */
  upscaleMode: TextureUpscaleMode = TextureUpscaleMode.Off;
  private frame: MovieFrame | null = null;
  private revision = Number.NaN;
  private planes: Texture[] | null = null;
  private group: GPUBindGroup | null = null;
  private readonly uniform: GPUBuffer;
  private readonly uniformData = new Float32Array(12);
  private readonly layout: GPUBindGroupLayout;
  private readonly sampler: GPUSampler;
  private readonly module: GPUShaderModule;
  private readonly pipelineLayout: GPUPipelineLayout;
  private readonly pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();

  /** Created once the network code has loaded (it loads the first time upscaling is asked for). */
  private upscaler: GpuTextureUpscaler | null = null;
  private upscalerLoad: Promise<void> | null = null;
  /** Planes converted to colour for the network: the whole picture, unsharpened. */
  private readonly rgbUniform: GPUBuffer;
  private rgbGroup: GPUBindGroup | null = null;
  private readonly pictureModule: GPUShaderModule;
  private readonly pictureLayout: GPUBindGroupLayout;
  private readonly picturePipelineLayout: GPUPipelineLayout;
  private readonly picturePipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  private readonly pictureUniform: GPUBuffer;
  /** The network the last frame went through, the frame and mode it holds, and how it is drawn. */
  private upscaled: { network: UpscaleNetwork; revision: number; group: GPUBindGroup } | null = null;

  constructor(private readonly device: GPUDevice) {
    const plane = { visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' as const } };
    this.layout = device.createBindGroupLayout({
      label: 'movie',
      entries: [
        { binding: 0, visibility: ShaderStage.VERTEX | ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, ...plane },
        { binding: 2, ...plane },
        { binding: 3, ...plane },
        { binding: 4, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    this.pipelineLayout = device.createPipelineLayout({ label: 'movie', bindGroupLayouts: [this.layout] });
    this.module = device.createShaderModule({ label: 'odyssey-movie', code: movieSource });
    this.sampler = device.createSampler({ label: 'movie', minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.uniform = device.createBuffer({ label: 'movie', size: this.uniformData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.rgbUniform = device.createBuffer({ label: 'movie-rgb', size: this.uniformData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.pictureUniform = device.createBuffer({ label: 'movie-picture', size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.pictureModule = device.createShaderModule({ label: 'movie-picture', code: PICTURE_WGSL });
    this.pictureLayout = device.createBindGroupLayout({
      label: 'movie-picture',
      entries: [
        { binding: 0, visibility: ShaderStage.VERTEX, buffer: { type: 'uniform' } },
        { binding: 1, ...plane },
        { binding: 2, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    this.picturePipelineLayout = device.createPipelineLayout({ label: 'movie-picture', bindGroupLayouts: [this.pictureLayout] });
  }

  /** Follow the movie; true while one is showing. */
  sync(frame: MovieFrame | null | undefined): boolean {
    this.frame = frame?.visible ? frame : null;
    this.enabled = !!this.frame;
    return this.enabled;
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    const frame = this.frame;
    const view = target.color.createView();
    if (!frame || !this.upload(frame)) {
      // Before the first frame decodes: black.
      encoder.beginRenderPass({ label: 'movie-clear', colorAttachments: [{ view, loadOp: 'clear', clearValue: BLACK, storeOp: 'store' }] }).end();
      return;
    }
    const [sx, sy] = movieRect(frame.width, frame.height, target.color.width, target.color.height);
    const upscaled = this.upscale(encoder, frame);
    const pass = encoder.beginRenderPass({ label: 'movie', colorAttachments: [{ view, loadOp: 'clear', clearValue: BLACK, storeOp: 'store' }] });
    if (upscaled) {
      this.device.queue.writeBuffer(this.pictureUniform, 0, new Float32Array([sx, sy, 0, 0]));
      pass.setPipeline(this.picturePipeline(target.format));
      pass.setBindGroup(0, upscaled);
    } else {
      this.device.queue.writeBuffer(this.uniform, 0, this.frameUniform(frame, sx, sy, MOVIE_SHARPNESS));
      pass.setPipeline(this.pipeline(target.format));
      pass.setBindGroup(0, this.group!);
    }
    pass.draw(6);
    pass.end();
  }

  dispose(): void {
    for (const plane of this.planes ?? []) plane.dispose();
    this.planes = null;
    this.group = null;
    this.rgbGroup = null;
    this.upscaled = null;
    this.upscaler?.dispose();
    this.upscaler = null;
    this.uniform.destroy();
    this.rgbUniform.destroy();
    this.pictureUniform.destroy();
  }

  private frameUniform(frame: MovieFrame, sx: number, sy: number, sharpness: number): Float32Array<ArrayBuffer> {
    const u = this.uniformData;
    const [lumaRows, chromaRows] = movieRowScales(frame);
    u.set([sx, sy, 0, 0, frame.yWidth, frame.yHeight, frame.yScale, frame.uvScale, sharpness, lumaRows, chromaRows, 0]);
    return u;
  }

  /**
   * The bind group drawing this frame doubled, or null to draw it as is
   * (upscaling off, or its network code still loading). The network runs only
   * when a new frame (or mode) arrives; redraws reuse its output.
   */
  private upscale(encoder: GPUCommandEncoder, frame: MovieFrame): GPUBindGroup | null {
    const mode = this.upscaleMode;
    if (mode === TextureUpscaleMode.Off || frame.width < 1 || frame.height < 1) return null;
    if (!this.upscaler) {
      this.upscalerLoad ??= GpuTextureUpscaler.load().then((anime4k) => {
        this.upscaler = new GpuTextureUpscaler(this.device, null, anime4k);
      }).catch((error) => {
        console.warn('GpuMovie: movie upscaler unavailable', error);
      });
      return null;
    }
    const network = this.upscaler.network(mode, frame.width, frame.height);
    let state = this.upscaled;
    if (!state || state.network !== network) {
      state = this.upscaled = {
        network,
        revision: Number.NaN,
        group: this.device.createBindGroup({
          label: 'movie-picture',
          layout: this.pictureLayout,
          entries: [
            { binding: 0, resource: { buffer: this.pictureUniform } },
            { binding: 1, resource: network.pipeline.getOutputTexture().createView() },
            { binding: 2, resource: this.sampler },
          ],
        }),
      };
    }
    if (state.revision !== frame.revision) {
      state.revision = frame.revision;
      // The whole picture in colour at its own size, unsharpened (the network sharpens).
      this.device.queue.writeBuffer(this.rgbUniform, 0, this.frameUniform(frame, 1, 1, 0));
      const pass = encoder.beginRenderPass({
        label: 'movie-rgb',
        colorAttachments: [{ view: network.input.createView(), loadOp: 'clear', clearValue: BLACK, storeOp: 'store' }],
      });
      pass.setPipeline(this.pipeline('rgba8unorm'));
      pass.setBindGroup(0, this.rgbGroup!);
      pass.draw(6);
      pass.end();
      network.pipeline.pass(encoder);
    }
    return state.group;
  }

  /** (Re)create the plane textures for the frame's size and upload a new frame. */
  private upload(frame: MovieFrame): boolean {
    if (frame.yWidth < 1 || frame.yHeight < 1 || frame.cWidth < 1 || frame.cHeight < 1) return false;
    const sizes: [number, number][] = [[frame.yWidth, frame.yHeight], [frame.cWidth, frame.cHeight], [frame.cWidth, frame.cHeight]];
    if (!this.planes || this.planes.some((p, i) => p.width !== sizes[i][0] || p.height !== sizes[i][1])) {
      for (const plane of this.planes ?? []) plane.dispose();
      const planes = sizes.map(([w, h], i) => new Texture(this.device, {
        label: ['movie-y', 'movie-u', 'movie-v'][i],
        size: [w, h],
        format: 'r8unorm',
        usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST,
      }));
      this.planes = planes;
      const group = (uniform: GPUBuffer, label: string) => this.device.createBindGroup({
        label,
        layout: this.layout,
        entries: [
          { binding: 0, resource: { buffer: uniform } },
          { binding: 1, resource: planes[0].createView() },
          { binding: 2, resource: planes[1].createView() },
          { binding: 3, resource: planes[2].createView() },
          { binding: 4, resource: this.sampler },
        ],
      });
      this.group = group(this.uniform, 'movie');
      this.rgbGroup = group(this.rgbUniform, 'movie-rgb');
      this.revision = Number.NaN;
      // New planes: the network's picture is from the old ones.
      if (this.upscaled) this.upscaled.revision = Number.NaN;
    }
    if (this.revision !== frame.revision) {
      this.revision = frame.revision;
      const data = [frame.y, frame.u, frame.v];
      this.planes.forEach((plane, i) => {
        const [w, h] = sizes[i];
        if (data[i].length < w * h) return;
        this.device.queue.writeTexture({ texture: plane.handle }, data[i], { bytesPerRow: w }, [w, h]);
      });
    }
    return true;
  }

  private pipeline(format: GPUTextureFormat): GPURenderPipeline {
    let pipeline = this.pipelines.get(format);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: 'movie',
        layout: this.pipelineLayout,
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: { module: this.module, entryPoint: 'fs_main', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      this.pipelines.set(format, pipeline);
    }
    return pipeline;
  }

  private picturePipeline(format: GPUTextureFormat): GPURenderPipeline {
    let pipeline = this.picturePipelines.get(format);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: 'movie-picture',
        layout: this.picturePipelineLayout,
        vertex: { module: this.pictureModule, entryPoint: 'vs' },
        fragment: { module: this.pictureModule, entryPoint: 'fs', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      this.picturePipelines.set(format, pipeline);
    }
    return pipeline;
  }
}
