import { Matrix4, Vector3, Vector4 } from "@math";
import { BufferUsage, ShaderStage, type PostEffect, type PostEffectTarget, type Texture } from "@gpu";
import type { IOdysseyModelFlare } from "@core/interface/odyssey/IOdysseyModelFlare";
import {
  ODYSSEY_FLARE_SPEED,
  ODYSSEY_LENS_FLARE_SIZE,
  flareElementColor,
  flareElementNdc,
  flareElementSize,
  flareFacing,
  isBeyondFlareRadius,
  stepFlareOcclusionFade,
} from "@engine/render/odysseyLensFlareMath";
import lensFlareSource from "@engine/render/gpu/shaders/odysseyLensFlare.wgsl";

/** A light that can throw a lens flare. */
export interface FlareLight {
  readonly flare: IOdysseyModelFlare | null;
  readonly color: { r: number; g: number; b: number };
  flareOcclusionFade: number;
  getWorldPosition(out: Vector3): Vector3;
}

/** The camera matrices the flares project through. */
export interface FlareCamera {
  readonly position: Vector3;
  readonly viewMatrix: Matrix4;
  readonly projectionMatrix: Matrix4;
}

/** One flare quad on screen. */
export interface FlareElement {
  texture: string;
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
  r: number;
  g: number;
  b: number;
}

export interface FlareOptions {
  delta: number;
  /** Whether the segment between two points is blocked (null skips the check and shows every flare fully). */
  occluded: ((from: Vector3, to: Vector3) => boolean) | null;
  /** Check from the camera to the light (true) or back. */
  reverseHit?: boolean;
  lensFlareSize?: number;
  flareSpeed?: number;
}

const _light = new Vector3();
const _view = new Vector3();
const _clip = new Vector4();

/** NDC xy of an eye-space point, or null behind the eye. */
function projectEye(projection: Matrix4, x: number, y: number, z: number): { x: number; y: number } | null {
  const p = projection.elements;
  const w = p[3] * x + p[7] * y + p[11] * z + p[15];
  if (w <= 1e-8) return null;
  return { x: (p[0] * x + p[4] * y + p[8] * z + p[12]) / w, y: (p[1] * x + p[5] * y + p[9] * z + p[13]) / w };
}

/**
 * The flare quads this frame: each light within its flare radius and in
 * front of the camera, faded by line of sight, throws its elements along the
 * line through the screen centre (light NDC × position), sized on the eye's
 * z = −2 plane and coloured by shift + light colour, facing and falloff.
 */
export function computeFlareElements(lights: Iterable<FlareLight>, camera: FlareCamera, options: FlareOptions, out: FlareElement[] = []): FlareElement[] {
  out.length = 0;
  const lensFlareSize = options.lensFlareSize ?? ODYSSEY_LENS_FLARE_SIZE;
  const speed = options.flareSpeed ?? ODYSSEY_FLARE_SPEED;
  const reverse = options.reverseHit ?? true;
  const projection = camera.projectionMatrix;
  for (const light of lights) {
    const flare = light.flare;
    if (!flare?.colorShifts?.length) continue;
    light.getWorldPosition(_light);
    const radius = flare.radius || 0;
    if (isBeyondFlareRadius(camera.position.distanceTo(_light), radius)) continue;
    _view.copy(_light).applyMatrix4(camera.viewMatrix);
    const viewLength = _view.length();
    if (viewLength < 1e-8) continue;

    if (options.occluded) {
      const occluded = reverse ? options.occluded(camera.position, _light) : options.occluded(_light, camera.position);
      const stepped = stepFlareOcclusionFade(light.flareOcclusionFade, occluded, options.delta, speed);
      light.flareOcclusionFade = stepped.fade;
      if (stepped.skipDraw) continue;
    } else {
      light.flareOcclusionFade = 1;
    }
    // One behind the camera keeps fading in and out unseen, ready for a cut or a turn.
    if (_view.z >= 0) continue;

    const facing = flareFacing(_view.z / viewLength);
    _clip.set(_view.x, _view.y, _view.z, 1).applyMatrix4(projection);
    if (_clip.w <= 1e-8) continue;
    const lightX = _clip.x / _clip.w, lightY = _clip.y / _clip.w;
    const center = projectEye(projection, 0, 0, -2);
    if (!center) continue;

    const count = Math.min(flare.colorShifts.length, flare.sizes.length || flare.colorShifts.length, flare.positions.length || flare.colorShifts.length);
    for (let i = 0; i < count; i++) {
      const texture = flare.textures[i];
      if (!texture) continue;
      const size = flareElementSize(flare.sizes[i] ?? 0, viewLength, radius, lensFlareSize);
      if (size <= 0) continue;
      const shift = flare.colorShifts[i];
      const rgb = flareElementColor({
        shiftR: shift?.r ?? 0, shiftG: shift?.g ?? 0, shiftB: shift?.b ?? 0,
        lightR: light.color.r, lightG: light.color.g, lightB: light.color.b,
        occlusionFade: light.flareOcclusionFade, facing, distance: viewLength, flareRadius: radius,
      });
      if (rgb.r + rgb.g + rgb.b <= 1e-4) continue;
      const side = projectEye(projection, size, 0, -2);
      const up = projectEye(projection, 0, size, -2);
      if (!side) continue;
      const halfWidth = Math.abs(side.x - center.x);
      const halfHeight = up ? Math.abs(up.y - center.y) : halfWidth;
      if (halfWidth < 1e-6 && halfHeight < 1e-6) continue;
      const ndc = flareElementNdc(lightX, lightY, flare.positions[i] ?? 0);
      out.push({ texture, x: ndc.x, y: ndc.y, halfWidth: Math.max(halfWidth, 1e-6), halfHeight: Math.max(halfHeight, 1e-6), r: rgb.r, g: rgb.g, b: rgb.b });
    }
  }
  return out;
}

const ELEMENT_FLOATS = 8;

/**
 * Lens flares as a final-stage post effect (after the video effects): the
 * elements `computeFlareElements` placed, drawn as additive quads, one
 * instance each with its flare texture.
 */
export class GpuLensFlares implements PostEffect {
  readonly stage = 'final' as const;
  enabled = false;
  /** This frame's elements (set by the caller). */
  readonly elements: FlareElement[] = [];
  /** Resolves a flare texture by resref (null until loaded). */
  textureFor: (name: string) => Texture | null = () => null;
  private readonly elementLayout: GPUBindGroupLayout;
  private readonly textureLayout: GPUBindGroupLayout;
  private readonly pipelineLayout: GPUPipelineLayout;
  private readonly module: GPUShaderModule;
  private readonly sampler: GPUSampler;
  private readonly pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  private readonly textureGroups = new WeakMap<Texture, GPUBindGroup>();
  private buffer: GPUBuffer | null = null;
  private bufferGroup: GPUBindGroup | null = null;
  private data = new Float32Array(0);
  /** Force Sight: elements draw as their luminance times this (0 = off). */
  desaturate = 0;

  constructor(private readonly device: GPUDevice) {
    this.elementLayout = device.createBindGroupLayout({
      label: 'lens-flare-elements',
      entries: [{ binding: 0, visibility: ShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }],
    });
    this.textureLayout = device.createBindGroupLayout({
      label: 'lens-flare-texture',
      entries: [
        { binding: 0, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 1, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      ],
    });
    this.pipelineLayout = device.createPipelineLayout({ label: 'lens-flare', bindGroupLayouts: [this.elementLayout, this.textureLayout] });
    this.module = device.createShaderModule({ label: 'odyssey-lens-flare', code: lensFlareSource });
    this.sampler = device.createSampler({ label: 'lens-flare', minFilter: 'linear', magFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    const draws: { index: number; group: GPUBindGroup }[] = [];
    const count = this.elements.length;
    if (!count) return;
    this.ensureBuffer(count);
    const d = this.data;
    for (let i = 0; i < count; i++) {
      const e = this.elements[i];
      const texture = this.textureFor(e.texture);
      if (!texture) continue;
      const o = i * ELEMENT_FLOATS;
      d[o] = e.x; d[o + 1] = e.y; d[o + 2] = e.halfWidth; d[o + 3] = e.halfHeight;
      d[o + 4] = e.r; d[o + 5] = e.g; d[o + 6] = e.b; d[o + 7] = this.desaturate;
      draws.push({ index: i, group: this.textureGroup(texture) });
    }
    if (!draws.length) return;
    this.device.queue.writeBuffer(this.buffer!, 0, d, 0, count * ELEMENT_FLOATS);
    const pass = encoder.beginRenderPass({
      label: 'lens-flares',
      colorAttachments: [{ view: target.color.createView(), loadOp: 'load', storeOp: 'store' }],
    });
    pass.setPipeline(this.pipeline(target.format));
    pass.setBindGroup(0, this.bufferGroup!);
    for (const draw of draws) {
      pass.setBindGroup(1, draw.group);
      pass.draw(4, 1, 0, draw.index);
    }
    pass.end();
  }

  dispose(): void {
    this.buffer?.destroy();
    this.buffer = null;
  }

  private ensureBuffer(count: number): void {
    if (this.data.length >= count * ELEMENT_FLOATS && this.buffer) return;
    const capacity = Math.max(16, 1 << Math.ceil(Math.log2(count)));
    this.data = new Float32Array(capacity * ELEMENT_FLOATS);
    this.buffer?.destroy();
    this.buffer = this.device.createBuffer({ label: 'lens-flare-elements', size: this.data.byteLength, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
    this.bufferGroup = this.device.createBindGroup({ label: 'lens-flare-elements', layout: this.elementLayout, entries: [{ binding: 0, resource: { buffer: this.buffer } }] });
  }

  private textureGroup(texture: Texture): GPUBindGroup {
    let group = this.textureGroups.get(texture);
    if (!group) {
      group = this.device.createBindGroup({
        label: 'lens-flare-texture',
        layout: this.textureLayout,
        entries: [
          { binding: 0, resource: texture.createView({ dimension: '2d' }) },
          { binding: 1, resource: this.sampler },
        ],
      });
      this.textureGroups.set(texture, group);
    }
    return group;
  }

  private pipeline(format: GPUTextureFormat): GPURenderPipeline {
    let pipeline = this.pipelines.get(format);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: 'lens-flares',
        layout: this.pipelineLayout,
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: {
          module: this.module,
          entryPoint: 'fs_main',
          targets: [{
            format,
            blend: {
              color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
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
