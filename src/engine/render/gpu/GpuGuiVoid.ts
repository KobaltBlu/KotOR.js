import { ShaderStage, Texture, TextureUsage } from "@gpu";
import type { GuiVoidSource } from "@engine/gui/GuiDrawState";
import noiseSource from "@engine/render/gpu/shaders/simplexNoise.wgsl";
import bakeSource from "@engine/render/gpu/shaders/odysseyGuiVoidBake.wgsl";
import voidSource from "@engine/render/gpu/shaders/odysseyGuiVoid.wgsl";

/** The void's baked noise volume and god ray map, shared by every menu on a device. */
interface VoidResources {
  fog: Texture;
  rays: Texture;
}

const resources = new WeakMap<GPUDevice, VoidResources>();

/** Bake the fog volume once (a compute pass over every slice) and upload the god rays. */
function voidResources(device: GPUDevice, source: GuiVoidSource): VoidResources {
  let res = resources.get(device);
  if (res) return res;
  const cfg = source.fogVolume;
  const fog = new Texture(device, {
    label: 'gui-void-fog',
    size: [cfg.sliceWidth, cfg.sliceHeight, cfg.frameCount],
    dimension: '3d',
    format: 'rgba8unorm',
    usage: TextureUsage.STORAGE_BINDING | TextureUsage.TEXTURE_BINDING,
  });
  const module = device.createShaderModule({ label: 'gui-void-bake', code: noiseSource + bakeSource });
  const pipeline = device.createComputePipeline({ label: 'gui-void-bake', layout: 'auto', compute: { module, entryPoint: 'bake_main' } });
  const params = device.createBuffer({ label: 'gui-void-bake', size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(params, 0, new Float32Array([0, cfg.periodSeconds, cfg.loopBlendStart, 0, cfg.pExtentX, cfg.pExtentY, cfg.sliceWidth, cfg.sliceHeight]));
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: params } },
      { binding: 1, resource: fog.createView({ dimension: '3d' }) },
    ],
  });
  const encoder = device.createCommandEncoder({ label: 'gui-void-bake' });
  const pass = encoder.beginComputePass({ label: 'gui-void-bake' });
  pass.setPipeline(pipeline);
  pass.setBindGroup(0, group);
  pass.dispatchWorkgroups(Math.ceil(cfg.sliceWidth / 8), Math.ceil(cfg.sliceHeight / 8), cfg.frameCount);
  pass.end();
  device.queue.submit([encoder.finish()]);
  params.destroy();

  const size = source.godRays.size;
  const rays = new Texture(device, {
    label: 'gui-void-rays',
    size: [size, size],
    format: 'r8unorm',
    usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST,
  });
  device.queue.writeTexture({ texture: rays.handle }, source.godRays.data, { bytesPerRow: size }, [size, size]);
  res = { fog, rays };
  resources.set(device, res);
  return res;
}

/**
 * The menu void drawn natively into a texture the GUI shows behind the
 * menu: the radial wash, metal fog from the baked volume and god rays.
 */
export class GpuGuiVoid {
  private color: Texture | null = null;
  private pipeline: GPURenderPipeline | null = null;
  private group: GPUBindGroup | null = null;
  private readonly uniform: GPUBuffer;
  private readonly data = new Float32Array(12);

  constructor(private readonly device: GPUDevice) {
    this.uniform = device.createBuffer({ label: 'gui-void', size: this.data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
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
        format: 'rgba8unorm',
        usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING,
      });
    }
    if (!this.pipeline) this.build(source);
    const c = source.color, r = source.godRayRotation;
    this.data.set([source.fogTime, source.heightOverWidth, source.colorIntensity, source.intensity, c.r, c.g, c.b, 0, r.x, r.y, 0, 0]);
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

  private build(source: GuiVoidSource): void {
    const device = this.device;
    const { fog, rays } = voidResources(device, source);
    const layout = device.createBindGroupLayout({
      label: 'gui-void',
      entries: [
        { binding: 0, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '3d' } },
        { binding: 2, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 3, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    // Clamped across the slice, wrapping in time.
    const sampler = device.createSampler({ label: 'gui-void', minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', addressModeW: 'repeat' });
    this.group = device.createBindGroup({
      label: 'gui-void',
      layout,
      entries: [
        { binding: 0, resource: { buffer: this.uniform } },
        { binding: 1, resource: fog.createView({ dimension: '3d' }) },
        { binding: 2, resource: rays.createView() },
        { binding: 3, resource: sampler },
      ],
    });
    const module = device.createShaderModule({ label: 'gui-void', code: voidSource });
    this.pipeline = device.createRenderPipeline({
      label: 'gui-void',
      layout: device.createPipelineLayout({ label: 'gui-void', bindGroupLayouts: [layout] }),
      vertex: { module, entryPoint: 'vs_main' },
      fragment: { module, entryPoint: 'fs_main', targets: [{ format: 'rgba8unorm' }] },
      primitive: { topology: 'triangle-list' },
    });
  }
}
