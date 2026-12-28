import { BufferUsage, Texture, TextureUsage, coveringPass, type PassCache, type PostEffect, type PostEffectTarget } from "@gpu";
import filmGlowSource from "@engine/render/gpu/shaders/odysseyFilmGlow.wgsl";

/** How much of each part of the glow shows. Zero is none. */
export interface FilmGlowAmounts {
  /** The red-orange rim around bright things. */
  halation: number;
  /** The wide veil around them, in their own colour. */
  diffusion: number;
}

export const NO_FILM_GLOW: Readonly<FilmGlowAmounts> = Object.freeze({ halation: 0, diffusion: 0 });
/** The Film Glow option at a strength of 1. */
export const FILM_GLOW_LOOK: Readonly<FilmGlowAmounts> = Object.freeze({ halation: 0.4, diffusion: 0.3 });

/** Lines of the largest blurred copy, whatever the picture's size, so the glow is as wide and costs as much at any resolution. */
export const FILM_GLOW_LINES = 270;
const LEVELS = 5;
const FORMAT: GPUTextureFormat = 'rgba16float';

/** The sizes of the blurred copies for a picture, largest first. */
export function filmGlowSizes(width: number, height: number): [number, number][] {
  const lines = Math.min(FILM_GLOW_LINES, height);
  return Array.from({ length: LEVELS }, (_, i) => [
    Math.max(1, Math.round((width * lines) / height / 2 ** i)), Math.max(1, Math.round(lines / 2 ** i)),
  ]);
}

/** The option's glow and a machinima filter's together: whichever is stronger of each part. */
export function strongestGlow(a: Readonly<FilmGlowAmounts>, b: Readonly<FilmGlowAmounts>): FilmGlowAmounts {
  return { halation: Math.max(a.halation, b.halation), diffusion: Math.max(a.diffusion, b.diffusion) };
}

type Stage = 'extract' | 'down' | 'up' | 'rim' | 'composite';
interface Draw { stage: Stage; into: PassCache; target: Texture; group: GPUBindGroup }

/**
 * The glow of film around bright things (see odysseyFilmGlow.wgsl), for the
 * Film Glow option and the machinima filters. Set the amounts every frame;
 * nothing runs while they are zero.
 *
 * @file GpuFilmGlow.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GpuFilmGlow implements PostEffect {
  readonly stage = 'scene' as const;
  private shown = NO_FILM_GLOW;
  private before = NO_FILM_GLOW;
  private split = 0;
  private readonly module: GPUShaderModule;
  private readonly sampler: GPUSampler;
  private readonly params: GPUBuffer;
  private readonly data = new Float32Array(8);
  private readonly pipelines = new Map<string, GPURenderPipeline>();
  private readonly extractInto = coveringPass('film-glow-extract');
  private readonly compositeInto = coveringPass('film-glow-composite');
  private width = 0;
  private height = 0;
  /** The bright parts, ever smaller; the same put back together (none for the smallest); and the rim's blur. */
  private levels: Texture[] = [];
  private joined: Texture[] = [];
  private rim: Texture | null = null;
  /** Everything between reading the scene and drawing over it. */
  private blurs: Draw[] = [];
  /** By the texture the scene is read from. */
  private groups = new WeakMap<Texture, { extract: GPUBindGroup; composite: GPUBindGroup }>();

  constructor(private readonly device: GPUDevice) {
    this.module = device.createShaderModule({ label: 'odyssey-film-glow', code: filmGlowSource });
    this.sampler = device.createSampler({ label: 'film-glow', minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.params = device.createBuffer({ label: 'film-glow', size: this.data.byteLength, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  }

  get enabled(): boolean {
    const { shown, before } = this;
    return Math.max(shown.halation, shown.diffusion, before.halation, before.diffusion) > 1e-3;
  }

  /** What to show, and `before` left of `split` (0 to 1 across the picture), to compare the two. */
  set(shown: Readonly<FilmGlowAmounts>, before: Readonly<FilmGlowAmounts> = NO_FILM_GLOW, split: number | null = null): void {
    this.shown = shown;
    this.before = split === null ? NO_FILM_GLOW : before;
    this.split = split ?? 0;
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    this.ensureTargets(target.color.width, target.color.height);
    this.data.set([this.shown.halation, this.shown.diffusion, this.before.halation, this.before.diffusion, this.split]);
    this.device.queue.writeBuffer(this.params, 0, this.data);
    const scene = target.replace();
    const { extract, composite } = this.sceneGroups(scene, target.format);
    this.draw(encoder, { stage: 'extract', into: this.extractInto, target: this.levels[0], group: extract }, FORMAT);
    for (const blur of this.blurs) this.draw(encoder, blur, FORMAT);
    this.draw(encoder, { stage: 'composite', into: this.compositeInto, target: target.color, group: composite }, target.format);
  }

  dispose(): void {
    this.disposeTargets();
    this.params.destroy();
  }

  private draw(encoder: GPUCommandEncoder, { stage, into, target, group }: Draw, format: GPUTextureFormat): void {
    const pass = encoder.beginRenderPass(into.into(target.createView()));
    pass.setPipeline(this.pipeline(stage, format));
    pass.setBindGroup(0, group);
    pass.draw(3);
    pass.end();
  }

  private ensureTargets(width: number, height: number): void {
    if (this.width === width && this.height === height) return;
    this.disposeTargets();
    this.width = width;
    this.height = height;
    const sizes = filmGlowSizes(width, height);
    const texture = (label: string, size: [number, number]) => new Texture(this.device, {
      label: `film-glow-${label}`, size, format: FORMAT, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.RENDER_ATTACHMENT,
    });
    this.levels = sizes.map((size, i) => texture(`level-${i}`, size));
    this.joined = sizes.slice(0, -1).map((size, i) => texture(`joined-${i}`, size));
    this.rim = texture('rim', sizes[0]);

    const blur = (stage: Stage, target: Texture, source: Texture, wide?: Texture) => {
      this.blurs.push({ stage, target, into: coveringPass(`film-glow-${stage}`), group: this.group(stage, FORMAT, source, wide) });
    };
    for (let i = 1; i < LEVELS; i++) blur('down', this.levels[i], this.levels[i - 1]);
    for (let i = LEVELS - 2; i >= 0; i--) blur('up', this.joined[i], this.levels[i], this.joined[i + 1] ?? this.levels[i + 1]);
    blur('rim', this.rim, this.levels[1]);
  }

  private disposeTargets(): void {
    for (const texture of [...this.levels, ...this.joined, this.rim]) texture?.dispose();
    this.levels = [];
    this.joined = [];
    this.rim = null;
    this.blurs = [];
    this.groups = new WeakMap();
  }

  private sceneGroups(scene: Texture, format: GPUTextureFormat): { extract: GPUBindGroup; composite: GPUBindGroup } {
    let groups = this.groups.get(scene);
    if (!groups) {
      groups = { extract: this.group('extract', FORMAT, scene), composite: this.group('composite', format, scene, this.joined[0], this.rim!) };
      this.groups.set(scene, groups);
    }
    return groups;
  }

  /** Each stage binds only what it reads. */
  private group(stage: Stage, format: GPUTextureFormat, source: Texture, wide?: Texture, rim?: Texture): GPUBindGroup {
    const entries: GPUBindGroupEntry[] = [
      { binding: 1, resource: this.sampler },
      { binding: 2, resource: source.createView() },
    ];
    if (stage === 'composite') entries.push({ binding: 0, resource: { buffer: this.params } });
    if (wide) entries.push({ binding: 3, resource: wide.createView() });
    if (rim) entries.push({ binding: 4, resource: rim.createView() });
    return this.device.createBindGroup({ label: `film-glow-${stage}`, layout: this.pipeline(stage, format).getBindGroupLayout(0), entries });
  }

  private pipeline(stage: Stage, format: GPUTextureFormat): GPURenderPipeline {
    const key = `${stage}|${format}`;
    let pipeline = this.pipelines.get(key);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: `film-glow-${stage}`,
        layout: 'auto',
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: { module: this.module, entryPoint: stage, targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      this.pipelines.set(key, pipeline);
    }
    return pipeline;
  }
}
