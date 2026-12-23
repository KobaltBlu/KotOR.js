import { BufferUsage, type PostEffect, type PostEffectTarget } from "@gpu";
import { aspectMaskSafeHalf } from "@engine/render/gpu/GpuAspectMask";
import pictureLayersSource from "@engine/render/gpu/shaders/odysseyPictureLayers.wgsl";

/** One thing a machinima sequence lays over the frame. Bars leave a centred frame of `aspect` clear. */
export type PictureLayer =
  | { kind: 'bars'; aspect: number }
  | { kind: 'solid'; color: readonly [number, number, number]; opacity: number };

/** Numbers per rectangle: left, bottom, right, top (NDC), then red, green, blue, alpha. */
const RECT_FLOATS = 8;

/** The rectangles that draw `layers` on a picture of this size, in order. */
export function pictureLayerRects(layers: readonly PictureLayer[], width: number, height: number): number[] {
  const out: number[] = [];
  for (const layer of layers) {
    if (layer.kind === 'solid') {
      if (layer.opacity > 0) out.push(-1, -1, 1, 1, ...layer.color, Math.min(1, layer.opacity));
      continue;
    }
    const safe = aspectMaskSafeHalf(width, height, layer.aspect);
    if (safe.x < 1 - 1e-6) out.push(-1, -1, -safe.x, 1, 0, 0, 0, 1, safe.x, -1, 1, 1, 0, 0, 0, 1);
    else if (safe.y < 1 - 1e-6) out.push(-1, -1, 1, -safe.y, 0, 0, 0, 1, -1, safe.y, 1, 1, 0, 0, 0, 1);
  }
  return out;
}

/**
 * What a machinima sequence lays over the picture, as the last final-stage
 * post effect: over the game's HUD and movies, so a fade takes everything
 * with it. Set `layers` every frame; nothing runs without any.
 */
export class GpuPictureLayers implements PostEffect {
  readonly stage = 'final' as const;
  layers: readonly PictureLayer[] = [];
  private readonly layout: GPUPipelineLayout;
  private readonly module: GPUShaderModule;
  private rects: GPUBuffer | null = null;
  private readonly pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();

  constructor(private readonly device: GPUDevice) {
    this.layout = device.createPipelineLayout({ label: 'picture-layers', bindGroupLayouts: [] });
    this.module = device.createShaderModule({ label: 'odyssey-picture-layers', code: pictureLayersSource });
  }

  get enabled(): boolean {
    return this.layers.length > 0;
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    const data = new Float32Array(pictureLayerRects(this.layers, target.color.width, target.color.height));
    if (!data.length) return;
    if (!this.rects || this.rects.size < data.byteLength) {
      this.rects?.destroy();
      this.rects = this.device.createBuffer({ label: 'picture-layers', size: Math.max(256, data.byteLength * 2), usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    }
    this.device.queue.writeBuffer(this.rects, 0, data);
    const pass = encoder.beginRenderPass({
      label: 'picture-layers',
      colorAttachments: [{ view: target.color.createView(), loadOp: 'load', storeOp: 'store' }],
    });
    pass.setPipeline(this.pipeline(target.format));
    pass.setVertexBuffer(0, this.rects);
    pass.draw(4, data.length / RECT_FLOATS);
    pass.end();
  }

  dispose(): void {
    this.rects?.destroy();
  }

  private pipeline(format: GPUTextureFormat): GPURenderPipeline {
    let pipeline = this.pipelines.get(format);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: 'picture-layers',
        layout: this.layout,
        vertex: {
          module: this.module, entryPoint: 'vs_main',
          buffers: [{
            arrayStride: RECT_FLOATS * 4, stepMode: 'instance',
            attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32x4' }],
          }],
        },
        fragment: {
          module: this.module, entryPoint: 'fs_main',
          targets: [{
            format,
            blend: {
              color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
              alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
            },
          }],
        },
        primitive: { topology: 'triangle-strip' },
      });
      this.pipelines.set(format, pipeline);
    }
    return pipeline;
  }
}
