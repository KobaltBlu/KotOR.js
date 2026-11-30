import { ShaderStage, TextureUsage, Texture, type PostEffect, type PostEffectTarget } from "@gpu";
import type { MovieFrame } from "@engine/video/MovieFrame";
import movieSource from "@engine/render/gpu/shaders/odysseyMovie.wgsl";

/** Luma sharpening applied to movie frames. */
const MOVIE_SHARPNESS = 0.35;

/** NDC half-size of a picture fitted inside the target at its own aspect. */
export function movieRect(width: number, height: number, targetWidth: number, targetHeight: number): [number, number] {
  const picture = width / Math.max(height, 1), target = targetWidth / Math.max(targetHeight, 1);
  return picture >= target ? [1, target / picture] : [picture / target, 1];
}

const BLACK: GPUColor = { r: 0, g: 0, b: 0, a: 1 };

/**
 * The movie as the last final-stage effect: the frame's planes uploaded when
 * they change and converted to colour, centred over black.
 */
export class GpuMovie implements PostEffect {
  readonly stage = 'final' as const;
  enabled = false;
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
    const u = this.uniformData;
    u.set([sx, sy, 0, 0, frame.yWidth, frame.yHeight, frame.yScale, frame.uvScale, MOVIE_SHARPNESS, 0, 0, 0]);
    this.device.queue.writeBuffer(this.uniform, 0, u);
    const pass = encoder.beginRenderPass({ label: 'movie', colorAttachments: [{ view, loadOp: 'clear', clearValue: BLACK, storeOp: 'store' }] });
    pass.setPipeline(this.pipeline(target.format));
    pass.setBindGroup(0, this.group!);
    pass.draw(6);
    pass.end();
  }

  dispose(): void {
    for (const plane of this.planes ?? []) plane.dispose();
    this.planes = null;
    this.group = null;
    this.uniform.destroy();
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
      this.group = this.device.createBindGroup({
        label: 'movie',
        layout: this.layout,
        entries: [
          { binding: 0, resource: { buffer: this.uniform } },
          { binding: 1, resource: planes[0].createView() },
          { binding: 2, resource: planes[1].createView() },
          { binding: 3, resource: planes[2].createView() },
          { binding: 4, resource: this.sampler },
        ],
      });
      this.revision = Number.NaN;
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
}
