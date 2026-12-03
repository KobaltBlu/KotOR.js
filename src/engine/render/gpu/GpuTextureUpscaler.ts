import { decodeBC, fullMipCount, Texture, TextureUsage, type BCFormat, type MipmapGenerator, type TextureSource, type UploadedTexture } from "@gpu";
import type { Anime4KPipeline } from "anime4k-webgpu";

/** INI value of the AI Texture Upscaling option. */
export enum TextureUpscaleMode {
  Off = 0,
  /** Anime4K CNNx2M: small network, quick on any GPU. */
  Fast = 1,
  /** Anime4K CNNx2UL: the largest 2x network, several times slower. */
  Quality = 2,
}

/** Sources outside this range stay as they are (tiny ones gain nothing, big ones cost too much memory). */
export const UPSCALE_MIN_SIZE = 16;
export const UPSCALE_MAX_SIZE = 512;
/** Networks kept alive at once, one per input size. */
const MAX_NETWORKS = 6;

type Anime4KModule = typeof import("anime4k-webgpu");

/** An Anime4K network for one input size: fill `input` (written or drawn into), then record `pipeline.pass`; its output is the doubled picture. */
export interface UpscaleNetwork {
  /** Level 0 of each source is written here, then run through `pipeline`. */
  input: GPUTexture;
  pipeline: Anime4KPipeline & { pipelines?: Anime4KPipeline[] };
}

export interface TextureUpscalerStats {
  textures: number;
  /** Source texels upscaled. */
  texels: number;
  /** CPU time spent decoding and recording, in ms. */
  cpuMs: number;
  networks: number;
}

const COMBINE_WGSL = /* wgsl */`
@group(0) @binding(0) var upscaled: texture_2d<f32>;
@group(0) @binding(1) var original: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;

@vertex
fn vs(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
  let uv = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
  return vec4f(uv * 2.0 - 1.0, 0.0, 1.0);
}

// The network gives colour only (its alpha is not meaningful): alpha is the
// source's, filtered up to the new size.
@fragment
fn fs(@builtin(position) position: vec4f) -> @location(0) vec4f {
  let size = vec2f(textureDimensions(upscaled));
  let rgb = textureLoad(upscaled, vec2i(position.xy), 0).rgb;
  let alpha = textureSampleLevel(original, linearSampler, position.xy / size, 0.0).a;
  return vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)), alpha);
}
`;

/**
 * Doubles world textures with an Anime4K CNN (WGSL compute shaders) as they
 * load: level 0 runs through the network once, the result gets a full mip
 * chain, and from then on it is an ordinary RGBA8 texture. Networks are kept
 * per input size so their intermediate textures are reused.
 */
export class GpuTextureUpscaler {
  private static modulePromise: Promise<Anime4KModule> | null = null;

  /** Load the network code (a separate chunk: its weights are several MB). */
  static load(): Promise<Anime4KModule> {
    return this.modulePromise ??= import(/* webpackChunkName: "anime4k" */ "anime4k-webgpu");
  }

  private readonly networks = new Map<string, UpscaleNetwork>();
  private readonly combine: GPURenderPipeline;
  private readonly sampler: GPUSampler;
  readonly stats: TextureUpscalerStats = { textures: 0, texels: 0, cpuMs: 0, networks: 0 };

  constructor(readonly device: GPUDevice, readonly mipmaps: MipmapGenerator | null, private readonly anime4k: Anime4KModule) {
    const module = device.createShaderModule({ label: 'upscale combine', code: COMBINE_WGSL });
    this.combine = device.createRenderPipeline({
      label: 'upscale combine',
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm' }] },
      primitive: { topology: 'triangle-list' },
    });
    this.sampler = device.createSampler({ label: 'upscale alpha', magFilter: 'linear', minFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat' });
  }

  /** Whether a source can be upscaled: one 2D image within the size range. */
  static accepts(source: TextureSource): boolean {
    if ((source.dimension ?? '2d') !== '2d' || source.layers.length !== 1) return false;
    const { width, height } = source;
    return Math.min(width, height) >= UPSCALE_MIN_SIZE && Math.max(width, height) <= UPSCALE_MAX_SIZE;
  }

  /** Upload `source` at twice its size, run through the mode's network. */
  upscale(source: TextureSource, mode: TextureUpscaleMode): UploadedTexture {
    const start = performance.now();
    const { width, height } = source;
    const network = this.network(mode, width, height);
    const level = source.layers[0][0];
    this.device.queue.writeTexture(
      { texture: network.input },
      rgbaPixels(source, level.data, width, height) as Uint8Array<ArrayBuffer>,
      { bytesPerRow: width * 4, rowsPerImage: height },
      [width, height, 1],
    );

    const outWidth = width * 2, outHeight = height * 2;
    const texture = new Texture(this.device, {
      label: `${source.label ?? 'texture'} (upscaled)`,
      size: [outWidth, outHeight, 1],
      format: 'rgba8unorm',
      mipLevelCount: this.mipmaps ? fullMipCount(outWidth, outHeight) : 1,
      usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST | TextureUsage.RENDER_ATTACHMENT,
    });
    const encoder = this.device.createCommandEncoder({ label: 'upscale' });
    network.pipeline.pass(encoder);
    const group = this.device.createBindGroup({
      layout: this.combine.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: network.pipeline.getOutputTexture().createView() },
        { binding: 1, resource: network.input.createView() },
        { binding: 2, resource: this.sampler },
      ],
    });
    const pass = encoder.beginRenderPass({
      label: 'upscale combine',
      colorAttachments: [{ view: texture.createView({ baseMipLevel: 0, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 } }],
    });
    pass.setPipeline(this.combine);
    pass.setBindGroup(0, group);
    pass.draw(3);
    pass.end();
    this.mipmaps?.generate(texture, encoder);
    this.device.queue.submit([encoder.finish()]);

    this.stats.textures++;
    this.stats.texels += width * height;
    this.stats.cpuMs += performance.now() - start;
    return { texture, dimension: '2d', compressed: false, hasAlpha: source.format !== 'bc1' };
  }

  dispose(): void {
    for (const network of this.networks.values()) destroyNetwork(network);
    this.networks.clear();
    this.stats.networks = 0;
  }

  /** The mode's network for a picture size, kept for reuse (the least recently used goes past a few). */
  network(mode: TextureUpscaleMode, width: number, height: number): UpscaleNetwork {
    const key = `${mode}:${width}x${height}`;
    let network = this.networks.get(key);
    if (network) {
      // Most recently used last.
      this.networks.delete(key);
      this.networks.set(key, network);
      return network;
    }
    if (this.networks.size >= MAX_NETWORKS) {
      const [oldest, evicted] = this.networks.entries().next().value!;
      this.networks.delete(oldest);
      destroyNetwork(evicted);
    }
    const input = this.device.createTexture({
      label: `upscale input ${width}x${height}`,
      size: [width, height, 1],
      format: 'rgba8unorm',
      usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST | TextureUsage.RENDER_ATTACHMENT,
    });
    const Net = mode === TextureUpscaleMode.Quality ? this.anime4k.CNNx2UL : this.anime4k.CNNx2M;
    network = { input, pipeline: new Net({ device: this.device, inputTexture: input }) };
    this.networks.set(key, network);
    this.stats.networks = this.networks.size;
    return network;
  }
}

function destroyNetwork(network: UpscaleNetwork): void {
  // Queued work keeps its resources alive until it completes.
  for (const stage of network.pipeline.pipelines ?? []) stage.getOutputTexture().destroy();
  network.pipeline.getOutputTexture().destroy();
  network.input.destroy();
}

/** Level 0 as RGBA8. */
function rgbaPixels(source: TextureSource, data: Uint8Array, width: number, height: number): Uint8Array {
  const bytes = width * height * 4;
  if (source.format.startsWith('bc')) return decodeBC(source.format as BCFormat, data, width, height);
  const out = new Uint8Array(bytes);
  out.set(data.subarray(0, bytes));
  if (source.format === 'bgra8') {
    for (let i = 0; i < bytes; i += 4) {
      const b = out[i];
      out[i] = out[i + 2];
      out[i + 2] = b;
    }
  }
  return out;
}
