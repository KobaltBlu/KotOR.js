import type { BindGroupLayoutCache } from '../core/BindGroupLayoutCache';
import { Buffer } from '../core/Buffer';
import { BufferUsage, DEPTH_FORMAT, ShaderStage, TextureUsage } from '../core/constants';
import type { GPULogger } from '../core/logger';
import type { PipelineCache } from '../core/PipelineCache';
import { Shader } from '../core/Shader';
import type { Mesh } from '../scene/Mesh';
import { shaderSources } from '../shaders';
import type { ShaderComposer } from '../shaders/ShaderComposer';
import type { GPUCamera } from './GPUCamera';
import type { PostEffect, PostEffectTarget } from './Renderer';
import type { RenderTargets } from './RenderTargets';

/** How one group of meshes is outlined. */
export interface OutlineStyle {
  /** 0xRRGGBB, linear. */
  color: number;
  /** Line opacity where the outlined surface is in view. */
  opacity: number;
  /** Line width in render pixels (up to OUTLINE_MAX_WIDTH). */
  width: number;
  /** Line opacity where the surface is behind the opaque scene (default 0: hidden). */
  hiddenOpacity?: number;
  /** Tint over the group's own visible pixels (default 0). */
  fill?: number;
  /** Tint over the group's pixels that are behind the opaque scene (default 0). */
  hiddenFill?: number;
}

/**
 * Meshes outlined as one shape: no line is drawn between them, so a model's
 * parts read as one silhouette. Higher priorities draw over lower ones where
 * lines meet (hover over idle, selected over both).
 */
export interface OutlineGroup extends OutlineStyle {
  meshes: Iterable<Mesh>;
  priority?: number;
}

export const OUTLINE_MAX_WIDTH = 6;
const MASK_FORMAT: GPUTextureFormat = 'rg32uint';
const GROUP_STRIDE = 256;
const STYLE_FLOATS = 8;

/** What the outline needs from the renderer that owns it. */
export interface OutlineHost {
  camera(): GPUCamera | null;
  /** Draw this frame's meshes that `groupOf` places in a group (>= 0) into `pass`, calling `bind` before each. */
  drawMasks(pass: GPURenderPassEncoder, depthCompare: GPUCompareFunction, groupOf: (mesh: Mesh) => number, bind: (group: number) => void): void;
}

/**
 * Screen-space selection outlines, as editors draw them: the outlined meshes
 * are drawn into a group/depth mask, then a full-screen pass draws an
 * even-width line around each group's silhouette over the scene colour,
 * dimmer where the group is behind other geometry. Groups with a hidden
 * style (selection, hover) are drawn into the mask after the rest, so they
 * show through other outlined objects too. Follows skinning and
 * animation, since the mask draws the frame's own deformed vertices.
 *
 * A post effect in the 'scene' stage (before overlays such as gizmos); while
 * any group is set it keeps the opaque scene depth (Renderer.keepSceneDepth)
 * to tell what is hidden.
 */
export class OutlineEffect implements PostEffect {
  readonly stage = 'scene' as const;
  enabled = false;
  private groups: OutlineGroup[] = [];
  private readonly meshGroups = new Map<Mesh, number>();
  /** Per group: drawn into the mask after the others, so it shows through them. */
  private xray: boolean[] = [];
  private groupBuffer: Buffer | null = null;
  private groupBindGroup: GPUBindGroup | null = null;
  private styleBuffer: Buffer | null = null;
  private readonly params: Buffer;
  private readonly shader: Shader;
  private compositeGroup: GPUBindGroup | null = null;
  private compositeKey = '';
  private emptyDepth: GPUTexture | null = null;
  private radius = 1;
  /** Bumped when the style buffer is reallocated. */
  private styleVersion = 0;

  constructor(
    private readonly device: GPUDevice,
    composer: ShaderComposer,
    private readonly layouts: BindGroupLayoutCache,
    private readonly pipelines: PipelineCache,
    private readonly targets: RenderTargets,
    private readonly host: OutlineHost,
    logger?: GPULogger,
  ) {
    layouts.get('outline-group', [{ binding: 0, visibility: ShaderStage.VERTEX | ShaderStage.FRAGMENT, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 16 } }]);
    layouts.get('outline', [
      { binding: 0, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'uint' } },
      { binding: 1, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
      { binding: 2, visibility: ShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
    ]);
    this.params = new Buffer(device, { label: 'outline-params', size: 16, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    this.shader = new Shader(device, composer.compose(shaderSources.outline), 'outline');
    void this.shader.check(logger);
  }

  /** Replace the outlined groups (call each frame they may change). */
  set(groups: readonly OutlineGroup[]): void {
    // Stable sort: the shader lets higher group numbers win.
    this.groups = groups.map((group, index) => ({ group, index }))
      .sort((a, b) => (a.group.priority ?? 0) - (b.group.priority ?? 0) || a.index - b.index)
      .map(({ group }) => group);
    this.meshGroups.clear();
    this.xray = this.groups.map((group) => (group.hiddenOpacity ?? 0) > 0 || (group.hiddenFill ?? 0) > 0);
    let radius = 0;
    for (let i = 0; i < this.groups.length; i++) {
      for (const mesh of this.groups[i].meshes) this.meshGroups.set(mesh, i);
      radius = Math.max(radius, outlineWidth(this.groups[i].width));
    }
    this.radius = Math.ceil(radius + 0.5);
    this.enabled = this.meshGroups.size > 0;
    if (this.enabled) this.writeGroups();
  }

  /** The group a mesh is outlined in, or -1. */
  groupOf(mesh: Mesh): number {
    return this.meshGroups.get(mesh) ?? -1;
  }

  private writeGroups(): void {
    const count = this.groups.length;
    const groupBytes = count * GROUP_STRIDE;
    if (!this.groupBuffer || this.groupBuffer.handle.size < groupBytes) {
      this.groupBuffer?.handle.destroy();
      this.groupBuffer = new Buffer(this.device, { label: 'outline-groups', size: Math.max(GROUP_STRIDE, nextPow2(groupBytes)), usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
      this.groupBindGroup = this.device.createBindGroup({
        label: 'outline-group',
        layout: this.layouts.get('outline-group', []),
        entries: [{ binding: 0, resource: { buffer: this.groupBuffer.handle, size: 16 } }],
      });
    }
    const ids = new Uint32Array(groupBytes / 4);
    for (let i = 0; i < count; i++) ids[i * (GROUP_STRIDE / 4)] = i + 1;
    this.groupBuffer.write(ids);

    const styleBytes = Math.max(1, count) * STYLE_FLOATS * 4;
    if (!this.styleBuffer || this.styleBuffer.handle.size < styleBytes) {
      this.styleBuffer?.handle.destroy();
      this.styleBuffer = new Buffer(this.device, { label: 'outline-styles', size: nextPow2(styleBytes), usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
      this.styleVersion++;
    }
    const styles = new Float32Array(count * STYLE_FLOATS);
    for (let i = 0; i < count; i++) {
      const style = this.groups[i], o = i * STYLE_FLOATS;
      styles[o] = ((style.color >> 16) & 255) / 255;
      styles[o + 1] = ((style.color >> 8) & 255) / 255;
      styles[o + 2] = (style.color & 255) / 255;
      styles[o + 3] = style.opacity;
      styles[o + 4] = outlineWidth(style.width);
      styles[o + 5] = style.hiddenOpacity ?? 0;
      styles[o + 6] = style.fill ?? 0;
      styles[o + 7] = style.hiddenFill ?? 0;
    }
    this.styleBuffer.write(styles);
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    const camera = this.host.camera();
    if (!camera || !this.groupBindGroup || !this.styleBuffer) return;
    const mask = this.targets.get('outlineMask', { format: MASK_FORMAT, usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING });
    const maskDepth = this.targets.get('outlineMaskDepth', { format: DEPTH_FORMAT, usage: TextureUsage.RENDER_ATTACHMENT });
    // Groups seen through geometry (selection, hover) draw in a second pass
    // over a fresh depth, so they keep their pixels in the mask even behind
    // other outlined objects.
    const groupBindGroup = this.groupBindGroup;
    for (const xray of [false, true]) {
      const maskPass = encoder.beginRenderPass({
        label: xray ? 'outline-mask-xray' : 'outline-mask',
        colorAttachments: [{ view: mask.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: xray ? 'load' : 'clear', storeOp: 'store' }],
        depthStencilAttachment: { view: maskDepth.createView(), depthClearValue: camera.depthClearValue, depthLoadOp: 'clear', depthStoreOp: 'discard' },
      });
      this.host.drawMasks(maskPass, camera.depthCompare, (mesh) => {
        const group = this.groupOf(mesh);
        return group >= 0 && this.xray[group] === xray ? group : -1;
      }, (group) => {
        maskPass.setBindGroup(1, groupBindGroup, [group * GROUP_STRIDE]);
      });
      maskPass.end();
    }

    const reversed = camera.depthClearValue === 0;
    this.params.write(new Float32Array([reversed ? 1 : 0, target.depth ? 1 : 0, this.radius, 0]));
    const depth = target.depth?.createView() ?? this.placeholderDepth().createView();
    const key = `${this.targets.generation}|${target.depth ? 'depth' : 'none'}|${this.styleVersion}`;
    if (!this.compositeGroup || this.compositeKey !== key) {
      this.compositeKey = key;
      this.compositeGroup = this.device.createBindGroup({
        label: 'outline',
        layout: this.layouts.get('outline', []),
        entries: [
          { binding: 0, resource: mask.createView() },
          { binding: 1, resource: depth },
          { binding: 2, resource: { buffer: this.styleBuffer.handle } },
          { binding: 3, resource: { buffer: this.params.handle } },
        ],
      });
    }
    const pipeline = this.pipelines.getRenderSync(`outline|${target.format}`, () => ({
      label: 'outline',
      layout: this.layouts.pipeline(['outline']),
      vertex: { module: this.shader.module, entryPoint: 'vs_main' },
      fragment: {
        module: this.shader.module,
        entryPoint: 'fs_main',
        targets: [{
          format: target.format,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
          },
        }],
      },
      primitive: { topology: 'triangle-list' },
    }));
    const pass = encoder.beginRenderPass({
      label: 'outline',
      colorAttachments: [{ view: target.color.createView(), loadOp: 'load', storeOp: 'store' }],
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, this.compositeGroup);
    pass.draw(3);
    pass.end();
  }

  /** Bound in place of the scene depth on frames that did not keep it. */
  private placeholderDepth(): GPUTexture {
    return this.emptyDepth ??= this.device.createTexture({ label: 'outline-no-depth', size: [1, 1], format: DEPTH_FORMAT, usage: TextureUsage.TEXTURE_BINDING });
  }

  dispose(): void {
    this.groupBuffer?.handle.destroy();
    this.styleBuffer?.handle.destroy();
    this.params.handle.destroy();
    this.emptyDepth?.destroy();
    this.groups = [];
    this.meshGroups.clear();
    this.enabled = false;
  }
}

function outlineWidth(width: number): number {
  return Math.min(OUTLINE_MAX_WIDTH, Math.max(0, Number.isFinite(width) ? width : 0));
}

function nextPow2(value: number): number {
  return 2 ** Math.ceil(Math.log2(Math.max(1, value)));
}
