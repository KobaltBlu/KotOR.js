import { Node } from './Node';
import type { Vector3 } from '@math';
import type { Geometry } from './Geometry';
import type { Material } from './Material';
import type { Skin } from './Skin';
import type { Dangly } from './Dangly';
import type { Instances } from './Instances';
import type { DrawOrder } from '../render/RenderList';

export type MeshTopology = 'triangle-list' | 'triangle-strip' | 'line-list' | 'line-strip' | 'point-list';

/** Geometry drawn with a material. */
export class Mesh extends Node {
  readonly isMesh = true;
  type = 'Mesh';
  topology: MeshTopology = 'triangle-list';
  /**
   * Static meshes with the same bundle group are recorded into one render
   * bundle (e.g. one per VIS room). Only used when `static` is true.
   */
  bundleGroup: string | number = 'default';
  /** Bump via markStaticChanged() when a static mesh's transform or geometry changes. */
  staticVersion = 0;
  /** Skinned on the GPU each frame when set (dynamic meshes only). */
  skin: Skin | null = null;
  /** Spring/wind simulated on the GPU each frame when set (dynamic meshes only). */
  dangly: Dangly | null = null;
  /** Drawn once per instance when set (dynamic, never bundled, culled per mesh, no shadows). */
  instances: Instances | null = null;
  /** Indices into the renderer's LightBuffer lighting this mesh this frame (up to three). */
  lights: number[] | null = null;
  /** Draw into the frame's shadow maps, whatever the material. */
  castShadow = false;
  /** Draw into the shadow maps and nowhere else (a rough stand-in for what is seen). */
  shadowOnly = false;
  /** False leaves it out of Renderer.pick (overlays that must not catch clicks). */
  pickable = true;
  /**
   * Query whether this transparent mesh draws any samples in the forward
   * pass (Renderer.occlusion), to tell whether something opaque hides it.
   */
  queryOcclusion = false;
  /**
   * Draw in the renderer's overlay pass (Renderer.overlay) instead of the
   * forward pass: over the scene with its own depth, wherever that effect
   * sits among the post effects (a HUD that speed blur must not smear).
   */
  overlay = false;
  /** Overrides the geometry's draw range (e.g. one material group of a shared geometry). */
  drawRange: { start: number; count: number } | null = null;
  /**
   * World point transparent draws are depth-sorted by, instead of the
   * bounding sphere's centre (e.g. a world-space particle emitter's origin).
   */
  sortCenter: Vector3 | null = null;
  /**
   * World units taken off the sort depth: among transparents at the same
   * depth, a larger bias draws later (e.g. a second pass over the same
   * particles).
   */
  sortBias = 0;
  /** Its place among the see-through draws before distance counts; null for a plain part of the scene. */
  order: DrawOrder | null = null;

  constructor(public geometry: Geometry, public material: Material) {
    super();
  }

  /** First index (indexed) or vertex drawn: `drawRange` when set, else the geometry's. */
  get drawStart(): number {
    return (this.drawRange ?? this.geometry.drawRange).start;
  }

  /** Number of indices or vertices drawn, clamped to the geometry. */
  get drawCount(): number {
    const range = this.drawRange;
    if (!range) return this.geometry.drawCount;
    const total = this.geometry.drawableCount;
    const start = Math.min(range.start, total);
    return Math.max(0, Math.min(total - start, range.count));
  }

  /** Number of indices or vertices the shadow pass draws: the geometry's shadow caps ride along with a full draw. */
  get shadowDrawCount(): number {
    return this.drawRange ? this.drawCount : this.geometry.shadowDrawCount;
  }

  markStaticChanged(): void {
    this.staticVersion++;
  }
}
