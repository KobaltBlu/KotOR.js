import type { Matrix4, Vector3Like } from '@math';
import { Buffer } from '../core/Buffer';
import { BufferUsage, TextureUsage } from '../core/constants';
import { Texture } from '../core/Texture';

/** Shadow-casting lights per frame (texture array layers). */
export const MAX_SHADOW_MAPS = 4;
export const SHADOW_MAP_FORMAT: GPUTextureFormat = 'depth32float';
/** Floats per light: viewProjection (16), position + influence (4), params (4). */
const LIGHT_FLOATS = 24;
/**
 * Header: count, texel size, radial fade start, edge fade width; constant
 * bias, slope bias, floor bias scale, floor normal z; soft local and distant
 * tap spacing, darkness floor, soft flag; soft local and distant depth
 * widths, unused x2.
 */
const HEADER_FLOATS = 16;
export const SHADOW_DATA_BYTES = (HEADER_FLOATS + MAX_SHADOW_MAPS * LIGHT_FLOATS) * 4;

/** One shadow-casting light for this frame. */
export interface ShadowLight {
  /** World → shadow clip space ([0, 1] depth, not reversed). */
  viewProjection: Matrix4;
  /** The light's world position (radial fade centre). */
  position: Vector3Like;
  /** Radius over which the shadow fades out around the light (XY plane). */
  influence: number;
  /** 0..1: how far the darkened term goes towards black-ish (see shadows.wgsl). */
  strength: number;
  /** 0 local … 1 distant (sun-like) light; scales the receiver bias. */
  distant?: number;
}

/**
 * The frame's shadow maps: a depth texture array with one layer per
 * shadow-casting light, their matrices and fade parameters in a uniform
 * buffer (bind group 0, bindings 4–6). The app fills it each frame with
 * `begin` / `add`; the renderer draws Mesh.castShadow meshes into each
 * layer and receivers (USE_SHADOWS) sample it.
 *
 * `generation` bumps when the texture is reallocated.
 */
export class ShadowMaps {
  readonly uniforms: Buffer;
  texture: Texture;
  size: number;
  count = 0;
  generation = 0;
  /** Fraction of the influence radius where the radial fade starts. */
  radialFadeStart = 0.65;
  /** Width of the fade at the map's edges, in UV units. */
  edgeFade = 0.05;
  /** Receiver depth bias in shadow NDC. */
  constantBias = 0.001;
  /** Receiver bias per unit tangent of the light's incidence angle (capped at 20). */
  slopeBias = 0.001;
  /** Bias scale on lightmapped floors (receivers facing up). */
  floorBiasScale = 0.15;
  /** Smallest normal z a lightmapped receiver counts as floor at. */
  contactNormalZ = 0.5;
  /**
   * Soft shadows (the Soft Shadows graphics option): every light takes a
   * weighted 5×5 PCF at the soft tap spacing with a widened depth compare.
   * Off, local lamps take a 3×3 one texel apart and distant lights one tap.
   */
  soft = false;
  /** Soft: local lights' PCF tap spacing in texels. */
  texelSpreadLocal = 3;
  /** Soft: distant lights' PCF tap spacing in texels. */
  texelSpreadDistant = 0.65;
  /** Soft: local lights' depth compare half-width (shadow NDC). */
  depthWidthLocal = 0.012;
  /** Soft: distant lights' depth compare half-width (shadow NDC). */
  depthWidthDistant = 0.003;
  /** Darkest a full-strength shadow leaves a receiver (fraction of its light). */
  minDarkness = 0.25;
  private readonly data = new Float32Array(SHADOW_DATA_BYTES / 4);
  private readonly layerViews: GPUTextureView[] = [];

  constructor(readonly device: GPUDevice, size = 2048) {
    this.size = size;
    this.uniforms = new Buffer(device, { label: 'shadow-data', size: SHADOW_DATA_BYTES, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    this.texture = this.allocate(size);
  }

  begin(): void {
    this.count = 0;
  }

  /** Add a shadow light; returns its layer, or -1 when every layer is taken. */
  add(light: ShadowLight): number {
    if (this.count >= MAX_SHADOW_MAPS) return -1;
    const o = HEADER_FLOATS + this.count * LIGHT_FLOATS;
    const d = this.data;
    d.set(light.viewProjection.elements, o);
    d[o + 16] = light.position.x; d[o + 17] = light.position.y; d[o + 18] = light.position.z; d[o + 19] = light.influence;
    d[o + 20] = Math.min(Math.max(light.strength, 0), 1); d[o + 21] = light.distant ?? 0; d[o + 22] = 0; d[o + 23] = 0;
    return this.count++;
  }

  /** The staged view-projection of a layer (shadow pass, tests). */
  viewProjection(layer: number): Float32Array {
    const o = HEADER_FLOATS + layer * LIGHT_FLOATS;
    return this.data.subarray(o, o + 16);
  }

  /** Read a staged light's position/influence and params back. */
  read(layer: number): number[] {
    const o = HEADER_FLOATS + layer * LIGHT_FLOATS + 16;
    return Array.from(this.data.subarray(o, o + 8));
  }

  /** Change the map resolution (reallocates the texture). */
  resize(size: number): void {
    if (size === this.size) return;
    this.texture.dispose();
    this.size = size;
    this.texture = this.allocate(size);
  }

  upload(): void {
    const d = this.data;
    d[0] = this.count; d[1] = 1 / this.size; d[2] = this.radialFadeStart; d[3] = this.edgeFade;
    d[4] = this.constantBias; d[5] = this.slopeBias; d[6] = this.floorBiasScale; d[7] = this.contactNormalZ;
    d[8] = this.texelSpreadLocal; d[9] = this.texelSpreadDistant; d[10] = this.minDarkness; d[11] = this.soft ? 1 : 0;
    d[12] = this.depthWidthLocal; d[13] = this.depthWidthDistant; d[14] = 0; d[15] = 0;
    this.device.queue.writeBuffer(this.uniforms.handle, 0, d.buffer, 0, (HEADER_FLOATS + Math.max(this.count, 1) * LIGHT_FLOATS) * 4);
  }

  /** Render-attachment view of one layer. */
  layerView(layer: number): GPUTextureView {
    return this.layerViews[layer] ??= this.texture.handle.createView({ dimension: '2d', baseArrayLayer: layer, arrayLayerCount: 1 });
  }

  /** Sampling view of every layer. */
  arrayView(): GPUTextureView {
    return this.texture.createView({ dimension: '2d-array' });
  }

  dispose(): void {
    this.texture.dispose();
    this.uniforms.dispose();
  }

  private allocate(size: number): Texture {
    this.layerViews.length = 0;
    this.generation++;
    return new Texture(this.device, {
      label: 'shadow-maps',
      size: { width: size, height: size, depthOrArrayLayers: MAX_SHADOW_MAPS },
      format: SHADOW_MAP_FORMAT,
      usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING,
    });
  }
}
