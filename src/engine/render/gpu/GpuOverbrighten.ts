import { type Texture, ShaderStage, coveringPass, type PostEffect, type PostEffectTarget } from "@gpu";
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
  private readonly drawInto = coveringPass('overbrighten');
  private readonly pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  /** By the texture the scene is read from. */
  private readonly groups = new WeakMap<Texture, GPUBindGroup>();

  constructor(private readonly device: GPUDevice) {
    this.groupLayout = device.createBindGroupLayout({
      label: 'overbrighten',
      entries: [{ binding: 0, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } }],
    });
    this.layout = device.createPipelineLayout({ label: 'overbrighten', bindGroupLayouts: [this.groupLayout] });
    this.module = device.createShaderModule({ label: 'odyssey-overbrighten', code: overbrightenSource });
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    const scene = target.replace();
    let group = this.groups.get(scene);
    if (!group) this.groups.set(scene, group = this.device.createBindGroup({ label: 'overbrighten', layout: this.groupLayout, entries: [{ binding: 0, resource: scene.createView() }] }));
    const pass = encoder.beginRenderPass(this.drawInto.into(target.color.createView()));
    pass.setPipeline(this.pipeline(target.format));
    pass.setBindGroup(0, group);
    pass.draw(3);
    pass.end();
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
