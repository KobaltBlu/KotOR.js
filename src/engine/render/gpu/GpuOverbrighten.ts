import { Texture, TextureUsage, ShaderStage, type PostEffect, type PostEffectTarget } from "@gpu";
import overbrightenSource from "@engine/render/gpu/shaders/odysseyOverbrighten.wgsl";

/**
 * Overbrighten (frame buffer modification 0x01): the scene colour through
 * the overbrighten curve, before bloom. Shipping leaves it off; the game
 * view enables it while the debug toggle is on in a roomed area with frame
 * buffer effects enabled.
 */
export class GpuOverbrighten implements PostEffect {
  readonly stage = 'scene' as const;
  enabled = false;
  private readonly groupLayout: GPUBindGroupLayout;
  private readonly layout: GPUPipelineLayout;
  private readonly module: GPUShaderModule;
  private readonly pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  private copy: Texture | null = null;
  private group: GPUBindGroup | null = null;

  constructor(private readonly device: GPUDevice) {
    this.groupLayout = device.createBindGroupLayout({
      label: 'overbrighten',
      entries: [{ binding: 0, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } }],
    });
    this.layout = device.createPipelineLayout({ label: 'overbrighten', bindGroupLayouts: [this.groupLayout] });
    this.module = device.createShaderModule({ label: 'odyssey-overbrighten', code: overbrightenSource });
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    const { width, height } = target.color;
    if (!this.copy || this.copy.width !== width || this.copy.height !== height || this.copy.handle.format !== target.format) {
      this.copy?.dispose();
      this.copy = new Texture(this.device, { label: 'overbrighten-scene', size: [width, height], format: target.format, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
      this.group = this.device.createBindGroup({ label: 'overbrighten', layout: this.groupLayout, entries: [{ binding: 0, resource: this.copy.createView() }] });
    }
    encoder.copyTextureToTexture({ texture: target.color.handle }, { texture: this.copy.handle }, [width, height]);
    const pass = encoder.beginRenderPass({
      label: 'overbrighten',
      colorAttachments: [{ view: target.color.createView(), loadOp: 'load', storeOp: 'store' }],
    });
    pass.setPipeline(this.pipeline(target.format));
    pass.setBindGroup(0, this.group!);
    pass.draw(3);
    pass.end();
  }

  dispose(): void {
    this.copy?.dispose();
  }

  private pipeline(format: GPUTextureFormat): GPURenderPipeline {
    let pipeline = this.pipelines.get(format);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: 'overbrighten',
        layout: this.layout,
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: { module: this.module, entryPoint: 'fs_main', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      this.pipelines.set(format, pipeline);
    }
    return pipeline;
  }
}
