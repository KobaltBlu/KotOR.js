import { BufferUsage, ShaderStage, Texture, TextureUsage } from "@gpu";
import type { GuiVoidSource } from "@engine/gui/GuiDrawState";
import { GUI_EDGE_NOISE_SIZE, GUI_FOG_VOLUME, GUI_GOD_RAY_SIZE } from "@engine/gui/guiVoid";
import periodicNoiseSource from "@engine/render/gpu/shaders/periodicNoise.wgsl";
import bakeSource from "@engine/render/gpu/shaders/odysseyGuiVoidBake.wgsl";
import voidSource from "@engine/render/gpu/shaders/odysseyGuiVoid.wgsl";

/** The void's baked fog volume and god ray map, shared by every menu on a device. */
interface VoidResources {
  fog: Texture;
  rays: Texture;
}

const resources = new WeakMap<GPUDevice, VoidResources>();

type Bake = { entryPoint: string; binding: number; view: GPUTextureView; dims: [number, number, number]; workgroup: [number, number, number] };

/** Run bake entry points from odysseyGuiVoidBake.wgsl, one compute pass each. */
function runBakes(device: GPUDevice, bakes: Bake[]): void {
  const module = device.createShaderModule({ label: 'gui-void-bake', code: periodicNoiseSource + bakeSource });
  const encoder = device.createCommandEncoder({ label: 'gui-void-bake' });
  const buffers: GPUBuffer[] = [];
  for (const { entryPoint, binding, view, dims, workgroup } of bakes) {
    const pipeline = device.createComputePipeline({ label: `gui-${entryPoint}`, layout: 'auto', compute: { module, entryPoint } });
    const params = device.createBuffer({ label: `gui-${entryPoint}`, size: 16, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    device.queue.writeBuffer(params, 0, new Float32Array([dims[0], dims[1], dims[2], 0]));
    buffers.push(params);
    const group = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: params } },
        { binding, resource: view },
      ],
    });
    const pass = encoder.beginComputePass({ label: `gui-${entryPoint}` });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(Math.ceil(dims[0] / workgroup[0]), Math.ceil(dims[1] / workgroup[1]), Math.ceil(dims[2] / workgroup[2]));
    pass.end();
  }
  device.queue.submit([encoder.finish()]);
  for (const buffer of buffers) buffer.destroy();
}

/** Bake the fog volume and the god ray map once per device. */
function voidResources(device: GPUDevice): VoidResources {
  let res = resources.get(device);
  if (res) return res;
  const { size, frameCount } = GUI_FOG_VOLUME;
  const fog = new Texture(device, {
    label: 'gui-void-fog',
    size: [size, size, frameCount],
    dimension: '3d',
    format: 'rgba8unorm',
    usage: TextureUsage.STORAGE_BINDING | TextureUsage.TEXTURE_BINDING,
  });
  const rays = new Texture(device, {
    label: 'gui-void-rays',
    size: [GUI_GOD_RAY_SIZE, GUI_GOD_RAY_SIZE],
    format: 'rgba8unorm',
    usage: TextureUsage.STORAGE_BINDING | TextureUsage.TEXTURE_BINDING,
  });
  runBakes(device, [
    { entryPoint: 'bake_fog', binding: 1, view: fog.createView({ dimension: '3d' }), dims: [size, size, frameCount], workgroup: [4, 4, 4] },
    { entryPoint: 'bake_rays', binding: 2, view: rays.createView(), dims: [GUI_GOD_RAY_SIZE, GUI_GOD_RAY_SIZE, 1], workgroup: [8, 8, 1] },
  ]);
  res = { fog, rays };
  resources.set(device, res);
  return res;
}

const edgeNoise = new WeakMap<GPUDevice, GPUTexture>();

/**
 * The tiling noise a menu background's edges fade with over the void (R / G
 * warp, B / A edge fields), baked once per device and shared.
 */
export function guiEdgeNoise(device: GPUDevice): GPUTexture {
  const cached = edgeNoise.get(device);
  if (cached) return cached;
  const texture = device.createTexture({
    label: 'gui-edge-noise',
    size: [GUI_EDGE_NOISE_SIZE, GUI_EDGE_NOISE_SIZE],
    format: 'rgba8unorm',
    usage: TextureUsage.STORAGE_BINDING | TextureUsage.TEXTURE_BINDING,
  });
  runBakes(device, [
    { entryPoint: 'bake_edge', binding: 3, view: texture.createView(), dims: [GUI_EDGE_NOISE_SIZE, GUI_EDGE_NOISE_SIZE, 1], workgroup: [8, 8, 1] },
  ]);
  edgeNoise.set(device, texture);
  return texture;
}

/** Uniform floats: timing, colour, rays, far + mid scroll, near scroll, space, far + mid stars, near stars. */
const UNIFORM_FLOATS = 40;

/**
 * The menu void drawn natively into a texture the GUI shows behind the
 * menu: the radial wash, metal fog from the baked volume and god rays. Drawn
 * at full resolution into a half-float target so the fog's dark gradients
 * reach the screen dithered rather than banded.
 */
export class GpuGuiVoid {
  private color: Texture | null = null;
  private pipeline: GPURenderPipeline | null = null;
  private group: GPUBindGroup | null = null;
  private readonly uniform: GPUBuffer;
  private readonly data = new Float32Array(UNIFORM_FLOATS);

  constructor(private readonly device: GPUDevice) {
    this.uniform = device.createBuffer({ label: 'gui-void', size: this.data.byteLength, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  }

  get texture(): Texture | null {
    return this.color;
  }

  render(source: GuiVoidSource): void {
    const device = this.device;
    const width = Math.max(1, Math.floor(source.width)), height = Math.max(1, Math.floor(source.height));
    if (!this.color || this.color.width !== width || this.color.height !== height) {
      this.color?.dispose();
      this.color = new Texture(device, {
        label: 'gui-void',
        size: [width, height],
        format: 'rgba16float',
        usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING,
      });
    }
    if (!this.pipeline) this.build();
    const c = source.color, r = source.godRayRotation, s = source.fogScroll, o = source.starOffset, m = source.moteOffset;
    this.data.set([
      source.fogTime, source.heightOverWidth, source.colorIntensity, source.intensity,
      c.r, c.g, c.b, source.grade,
      r.x, r.y, 0, 0,
      s[0], s[1], s[2], s[3],
      s[4], s[5], 0, 0,
      source.space, source.warp, source.seconds, source.pixelScale,
      o[0], o[1], o[2], o[3],
      o[4], o[5], 0, 0,
      m[0], m[1], m[2], m[3],
      m[4], m[5], 0, 0,
    ]);
    device.queue.writeBuffer(this.uniform, 0, this.data);
    const encoder = device.createCommandEncoder({ label: 'gui-void' });
    const pass = encoder.beginRenderPass({
      label: 'gui-void',
      colorAttachments: [{ view: this.color.createView(), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 1 }, storeOp: 'store' }],
    });
    pass.setPipeline(this.pipeline!);
    pass.setBindGroup(0, this.group!);
    pass.draw(3);
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  dispose(): void {
    this.color?.dispose();
    this.color = null;
    this.uniform.destroy();
  }

  private build(): void {
    const device = this.device;
    const { fog, rays } = voidResources(device);
    const layout = device.createBindGroupLayout({
      label: 'gui-void',
      entries: [
        { binding: 0, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '3d' } },
        { binding: 2, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 3, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 4, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    // The fog tiles across the screen and loops in time; the ray map stops at its edge.
    const fogSampler = device.createSampler({ label: 'gui-void-fog', minFilter: 'linear', magFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat' });
    const raySampler = device.createSampler({ label: 'gui-void-rays', minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.group = device.createBindGroup({
      label: 'gui-void',
      layout,
      entries: [
        { binding: 0, resource: { buffer: this.uniform } },
        { binding: 1, resource: fog.createView({ dimension: '3d' }) },
        { binding: 2, resource: rays.createView() },
        { binding: 3, resource: fogSampler },
        { binding: 4, resource: raySampler },
      ],
    });
    const module = device.createShaderModule({ label: 'gui-void', code: voidSource });
    this.pipeline = device.createRenderPipeline({
      label: 'gui-void',
      layout: device.createPipelineLayout({ label: 'gui-void', bindGroupLayouts: [layout] }),
      vertex: { module, entryPoint: 'vs_main' },
      fragment: { module, entryPoint: 'fs_main', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list' },
    });
  }
}
