import { BufferUsage, ShaderStage, Texture, TextureUsage, type PostEffect, type PostEffectTarget } from "@gpu";
import filmGrainSource from "@engine/render/gpu/shaders/odysseyFilmGrain.wgsl";

/** Film runs at this many pictures a second, each with a grain of its own. */
export const FILM_RATE = 24;
/** Size of a grain as a share of the picture's height: under two pixels at 1080. */
export const FILM_GRAIN_SIZE = 1 / 600;
/** Deviation of the grain where it shows most, in display values, at a strength of 1. */
export const FILM_GRAIN_DEVIATION = 0.018;
/** Pictures before the grain repeats. */
const FRAMES = 1 << 16;

/** A number from 0 to 1 that looks unrelated to those of the frames around it. */
const scatter = (frame: number, step: number): number => (frame * step) % 1;

/**
 * The uniform block (see odysseyFilmGrain.wgsl). `time` in seconds. Every
 * film picture starts its pattern somewhere else and turns it, so nothing
 * stands still on the screen.
 */
export function writeFilmGrainParams(out: Float32Array, strength: number, time: number, height: number): void {
  const frame = Math.floor(Math.max(0, time) * FILM_RATE) % FRAMES;
  const angle = scatter(frame, 0.6180339887) * Math.PI * 2;
  out.set([
    scatter(frame, 0.7548776662) * 512, scatter(frame, 0.5698402910) * 512, Math.cos(angle), Math.sin(angle),
    Math.max(1, height * FILM_GRAIN_SIZE), Math.max(0, strength) * FILM_GRAIN_DEVIATION, frame, 0,
  ]);
}

/**
 * The Film Grain option: the grain of 35mm film over the finished picture,
 * under the bars, the fades and the HUD, so black stays black and menus stay
 * clean. Set `time` every frame.
 *
 * @file GpuFilmGrain.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GpuFilmGrain implements PostEffect {
  readonly stage = 'final' as const;
  /** 1 is the look we chose; 0 is none. */
  strength = 0;
  /** The frame's time in seconds. */
  time = 0;
  private readonly layout: GPUBindGroupLayout;
  private readonly pipelineLayout: GPUPipelineLayout;
  private readonly module: GPUShaderModule;
  private readonly params: GPUBuffer;
  private readonly data = new Float32Array(8);
  private readonly pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  private copy: Texture | null = null;
  private group: GPUBindGroup | null = null;

  constructor(private readonly device: GPUDevice) {
    this.layout = device.createBindGroupLayout({
      label: 'film-grain',
      entries: [
        { binding: 0, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
        { binding: 1, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });
    this.pipelineLayout = device.createPipelineLayout({ label: 'film-grain', bindGroupLayouts: [this.layout] });
    this.module = device.createShaderModule({ label: 'odyssey-film-grain', code: filmGrainSource });
    this.params = device.createBuffer({ label: 'film-grain', size: this.data.byteLength, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  }

  get enabled(): boolean { return this.strength > 1e-3; }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    const { width, height } = target.color;
    this.ensureCopy(target);
    writeFilmGrainParams(this.data, this.strength, this.time, height);
    this.device.queue.writeBuffer(this.params, 0, this.data);
    encoder.copyTextureToTexture({ texture: target.color.handle }, { texture: this.copy!.handle }, [width, height]);
    const pass = encoder.beginRenderPass({
      label: 'film-grain',
      colorAttachments: [{ view: target.color.createView(), loadOp: 'load', storeOp: 'store' }],
    });
    pass.setPipeline(this.pipeline(target.format));
    pass.setBindGroup(0, this.group!);
    pass.draw(3);
    pass.end();
  }

  dispose(): void {
    this.copy?.dispose();
    this.params.destroy();
  }

  private ensureCopy({ color, format }: PostEffectTarget): void {
    if (this.copy && this.copy.width === color.width && this.copy.height === color.height && this.copy.handle.format === format) return;
    this.copy?.dispose();
    this.copy = new Texture(this.device, { label: 'film-grain-scene', size: [color.width, color.height], format, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
    this.group = this.device.createBindGroup({
      label: 'film-grain',
      layout: this.layout,
      entries: [
        { binding: 0, resource: this.copy.createView() },
        { binding: 1, resource: { buffer: this.params } },
      ],
    });
  }

  private pipeline(format: GPUTextureFormat): GPURenderPipeline {
    let pipeline = this.pipelines.get(format);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: 'film-grain',
        layout: this.pipelineLayout,
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: { module: this.module, entryPoint: 'fs_grain', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      this.pipelines.set(format, pipeline);
    }
    return pipeline;
  }
}
