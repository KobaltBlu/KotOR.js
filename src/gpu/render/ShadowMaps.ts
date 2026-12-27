import type { Matrix4, Vector3Like } from '@math';
import { Buffer } from '../core/Buffer';
import { BufferUsage, TextureUsage } from '../core/constants';
import { Texture } from '../core/Texture';

/** Shadow-casting lights per frame (texture array layers): the games only ever draw one. */
export const MAX_SHADOW_MAPS = 1;
export const SHADOW_MAP_FORMAT: GPUTextureFormat = 'depth32float';
/** Floats per light: viewProjection (16), position + influence (4), params (4), disc (4). */
const LIGHT_FLOATS = 28;
/** Header: count, soft flag, receiver bias, soft tap spacing. */
const HEADER_FLOATS = 4;
export const SHADOW_DATA_BYTES = (HEADER_FLOATS + MAX_SHADOW_MAPS * LIGHT_FLOATS) * 4;

/** One shadow-casting light for this frame. */
export interface ShadowLight {
  /** World → shadow clip space ([0, 1] depth, not reversed). */
  viewProjection: Matrix4;
  /** The light's world position. */
  position: Vector3Like;
  /** How far the light carries. */
  influence: number;
  /** 0..1: the light's fade; at 1 a hard shadow takes half the light at the disc's centre. */
  strength: number;
  /** 0 local … 1 distant (sun-like) light: distant ones shadow volumetric fog too. */
  distant?: number;
  /** The level disc the darkness is laid out on: strongest at its centre, gone at its rim. */
  disc: { x: number; y: number; z: number; radius: number };
}

/**
 * The frame's shadow maps: a depth texture array with one layer per
 * shadow-casting light, their matrices and darkness in a uniform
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
  /** Metres a receiver is moved towards the light before it is tested. */
  bias = 0.01;
  /** The Soft Shadows graphics option: a weighted 5×5 blur across the screen. Off, one crisp tap. */
  soft = false;
  /** Soft: tap spacing as a fraction of the screen's width and height. */
  tapSpacing = 1 / 512;
  private readonly data = new Float32Array(SHADOW_DATA_BYTES / 4);
  private readonly matrixViews = Array.from({ length: MAX_SHADOW_MAPS }, (_, layer) => {
    const o = HEADER_FLOATS + layer * LIGHT_FLOATS;
    return this.data.subarray(o, o + 16);
  });
  private readonly layerViews: GPUTextureView[] = [];

  constructor(readonly device: GPUDevice, size = 4096) {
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
    d[o + 24] = light.disc.x; d[o + 25] = light.disc.y; d[o + 26] = light.disc.z; d[o + 27] = light.disc.radius;
    return this.count++;
  }

  /** The staged view-projection of a layer (shadow pass, tests). */
  viewProjection(layer: number): Float32Array {
    return this.matrixViews[layer];
  }

  /** Read a staged light's position/influence, params and disc back. */
  read(layer: number): number[] {
    const o = HEADER_FLOATS + layer * LIGHT_FLOATS + 16;
    return Array.from(this.data.subarray(o, o + 12));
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
    d[0] = this.count; d[1] = this.soft ? 1 : 0; d[2] = this.bias; d[3] = this.tapSpacing;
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
