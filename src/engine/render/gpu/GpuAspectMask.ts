import { BufferUsage, ShaderStage, type PostEffect, type PostEffectTarget } from "@gpu";
import { MINIGAME_SAFE_ASPECT } from "@engine/render/shaders/pass/MiniGameAspectMaskGates";
import aspectMaskSource from "@engine/render/gpu/shaders/odysseyAspectMask.wgsl";

/** Half extent (NDC, 1 = full) of the centred safe rectangle: pillarbox when wider than `safeAspect`, else letterbox. */
export function aspectMaskSafeHalf(width: number, height: number, safeAspect = MINIGAME_SAFE_ASPECT): { x: number; y: number } {
  const screen = Math.max(width / Math.max(height, 1), 1e-4);
  const safe = Math.max(safeAspect, 1e-4);
  return screen > safe ? { x: safe / screen, y: 1 } : { x: 1, y: screen / safe };
}

/**
 * Swoop / turret 4:3 mask as the last final-stage post effect: black bars
 * over whatever lies outside the 4:3 frame the minigame HUD was made for.
 * The GUI is drawn later, full screen.
 */
export class GpuAspectMask implements PostEffect {
  readonly stage = 'final' as const;
  enabled = false;
  /** The frame left unmasked (4:3 for minigames; wider for a machinima letterbox). */
  safeAspect = MINIGAME_SAFE_ASPECT;
  private readonly group: GPUBindGroup;
  private readonly layout: GPUPipelineLayout;
  private readonly module: GPUShaderModule;
  private readonly params: GPUBuffer;
  private readonly data = new Float32Array(4);
  private readonly pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();

  constructor(private readonly device: GPUDevice) {
    const groupLayout = device.createBindGroupLayout({
      label: 'aspect-mask',
      entries: [{ binding: 0, visibility: ShaderStage.VERTEX, buffer: { type: 'uniform' } }],
    });
    this.layout = device.createPipelineLayout({ label: 'aspect-mask', bindGroupLayouts: [groupLayout] });
    this.module = device.createShaderModule({ label: 'odyssey-aspect-mask', code: aspectMaskSource });
    this.params = device.createBuffer({ label: 'aspect-mask', size: this.data.byteLength, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    this.group = device.createBindGroup({ label: 'aspect-mask', layout: groupLayout, entries: [{ binding: 0, resource: { buffer: this.params } }] });
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    const safe = aspectMaskSafeHalf(target.color.width, target.color.height, this.safeAspect);
    if (safe.x >= 1 && safe.y >= 1) return;
    this.data[0] = safe.x; this.data[1] = safe.y;
    this.device.queue.writeBuffer(this.params, 0, this.data);
    const pass = encoder.beginRenderPass({
      label: 'aspect-mask',
      colorAttachments: [{ view: target.color.createView(), loadOp: 'load', storeOp: 'store' }],
    });
    pass.setPipeline(this.pipeline(target.format));
    pass.setBindGroup(0, this.group);
    pass.draw(4, 2);
    pass.end();
  }

  dispose(): void {
    this.params.destroy();
  }

  private pipeline(format: GPUTextureFormat): GPURenderPipeline {
    let pipeline = this.pipelines.get(format);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: 'aspect-mask',
        layout: this.layout,
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: { module: this.module, entryPoint: 'fs_main', targets: [{ format }] },
        primitive: { topology: 'triangle-strip' },
      });
      this.pipelines.set(format, pipeline);
    }
    return pipeline;
  }
}
