import { ShaderStage } from '../core/constants';
import type { Texture } from '../core/Texture';
import { shaderSources } from '../shaders';

/**
 * Fills mip levels 1..n of a renderable colour texture from level 0 with a
 * linear downsample per level and layer. The texture needs
 * TEXTURE_BINDING | RENDER_ATTACHMENT usage.
 */
export class MipmapGenerator {
  private readonly module: GPUShaderModule;
  private readonly layout: GPUBindGroupLayout;
  private readonly sampler: GPUSampler;
  private readonly pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();

  constructor(readonly device: GPUDevice) {
    this.module = device.createShaderModule({ label: 'mipmap', code: shaderSources.mipmap });
    this.layout = device.createBindGroupLayout({
      label: 'mipmap',
      entries: [
        { binding: 0, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 1, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    this.sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
  }

  /** Record into `encoder`, or submit immediately when none is given. Optionally limit to a layer range. */
  generate(texture: Texture, encoder?: GPUCommandEncoder, baseLayer = 0, layerCount = texture.handle.depthOrArrayLayers - baseLayer): void {
    const handle = texture.handle;
    if (handle.mipLevelCount < 2) return;
    const own = !encoder;
    encoder ??= this.device.createCommandEncoder({ label: 'mipmaps' });
    const pipeline = this.pipeline(handle.format);
    for (let layer = baseLayer; layer < baseLayer + layerCount; layer++) {
      for (let level = 1; level < handle.mipLevelCount; level++) {
        const group = this.device.createBindGroup({
          layout: this.layout,
          entries: [
            { binding: 0, resource: handle.createView({ dimension: '2d', baseMipLevel: level - 1, mipLevelCount: 1, baseArrayLayer: layer, arrayLayerCount: 1 }) },
            { binding: 1, resource: this.sampler },
          ],
        });
        const pass = encoder.beginRenderPass({
          label: 'mipmap',
          colorAttachments: [{
            view: handle.createView({ dimension: '2d', baseMipLevel: level, mipLevelCount: 1, baseArrayLayer: layer, arrayLayerCount: 1 }),
            loadOp: 'clear',
            storeOp: 'store',
            clearValue: { r: 0, g: 0, b: 0, a: 0 },
          }],
        });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.draw(3);
        pass.end();
      }
    }
    if (own) this.device.queue.submit([encoder.finish()]);
  }

  private pipeline(format: GPUTextureFormat): GPURenderPipeline {
    let pipeline = this.pipelines.get(format);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: `mipmap:${format}`,
        layout: this.device.createPipelineLayout({ bindGroupLayouts: [this.layout] }),
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: { module: this.module, entryPoint: 'fs_main', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      this.pipelines.set(format, pipeline);
    }
    return pipeline;
  }
}

/** Number of levels in a full chain down to 1x1. */
export function fullMipCount(width: number, height: number): number {
  return Math.floor(Math.log2(Math.max(1, width, height))) + 1;
}
