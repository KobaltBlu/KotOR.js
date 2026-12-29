import { restingChanges } from './restingChanges';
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
  /** Drawn from a render bundle (set by StaticBundles): what it is drawn from is counted below. */
  bundled = false;
  /** Bumped when a bundled mesh's geometry, material, topology, overlay or static version changes. */
  static bundledChanges = 0;
  /** Passed over by the renderer while it stands still out of view (RestingObjects): what it is drawn from is counted when it changes. */
  resting = false;
  private _geometry: Geometry;
  private _material: Material;
  private _topology: MeshTopology = 'triangle-list';
  private _overlay = false;
  private _shadowOnly = false;
  private _staticVersion = 0;
  private _bundleGroup: string | number = 'default';
  private _skin: Skin | null = null;
  private _dangly: Dangly | null = null;
  private _instances: Instances | null = null;
  /** Indices into the renderer's LightBuffer lighting this mesh this frame (up to three). */
  lights: number[] | null = null;
  /** Draw into the frame's shadow maps, whatever the material. */
  castShadow = false;
  /** False leaves it out of Renderer.pick (overlays that must not catch clicks). */
  pickable = true;
  /**
   * Query whether this transparent mesh draws any samples in the forward
   * pass (Renderer.occlusion), to tell whether something opaque hides it.
   */
  queryOcclusion = false;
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
  /** How the renderer that drew it last draws it (kept by Renderer). */
  drawState: { readonly owner: object } | null = null;

  constructor(geometry: Geometry, material: Material) {
    super();
    this._geometry = geometry;
    this._material = material;
  }

  get geometry(): Geometry { return this._geometry; }
  set geometry(value: Geometry) {
    if (value === this._geometry) return;
    this._geometry = value;
    if (this.resting) this.woke();
    if (this.bundled) Mesh.bundledChanges++;
  }

  get material(): Material { return this._material; }
  set material(value: Material) {
    if (value === this._material) return;
    this._material = value;
    if (this.resting) this.woke();
    if (this.bundled) Mesh.bundledChanges++;
    if (this.collected) Node.collectChanges++;
  }

  get topology(): MeshTopology { return this._topology; }
  set topology(value: MeshTopology) {
    if (value === this._topology) return;
    this._topology = value;
    if (this.bundled) Mesh.bundledChanges++;
  }

  /**
   * Draw in the renderer's overlay pass (Renderer.overlay) instead of the
   * forward pass: over the scene with its own depth, wherever that effect
   * sits among the post effects (a HUD that speed blur must not smear).
   */
  get overlay(): boolean { return this._overlay; }
  set overlay(value: boolean) {
    if (value === this._overlay) return;
    this._overlay = value;
    if (this.bundled) Mesh.bundledChanges++;
  }

  /** Draw into the shadow maps and nowhere else (a rough stand-in for what is seen). */
  get shadowOnly(): boolean { return this._shadowOnly; }
  set shadowOnly(value: boolean) {
    if (value === this._shadowOnly) return;
    this._shadowOnly = value;
    if (this.collected) Node.collectChanges++;
  }

  /** Bump via markStaticChanged() when a static mesh's transform or geometry changes. */
  get staticVersion(): number { return this._staticVersion; }
  set staticVersion(value: number) {
    if (value === this._staticVersion) return;
    this._staticVersion = value;
    if (this.bundled) Mesh.bundledChanges++;
  }

  /**
   * Static meshes with the same bundle group are recorded into one render
   * bundle (e.g. one per VIS room). Only used when `static` is true.
   */
  get bundleGroup(): string | number { return this._bundleGroup; }
  set bundleGroup(value: string | number) {
    if (value === this._bundleGroup) return;
    this._bundleGroup = value;
    if (this.collected) Node.collectChanges++;
  }

  /** Skinned on the GPU each frame when set (dynamic meshes only). */
  get skin(): Skin | null { return this._skin; }
  set skin(value: Skin | null) {
    if (value === this._skin) return;
    this._skin = value;
    if (this.resting) this.woke();
    if (this.collected) Node.collectChanges++;
  }

  /** Spring/wind simulated on the GPU each frame when set (dynamic meshes only). */
  get dangly(): Dangly | null { return this._dangly; }
  set dangly(value: Dangly | null) {
    if (value === this._dangly) return;
    this._dangly = value;
    if (this.resting) this.woke();
    if (this.collected) Node.collectChanges++;
  }

  /** Drawn once per instance when set (dynamic, never bundled, culled per mesh, no shadows). */
  get instances(): Instances | null { return this._instances; }
  set instances(value: Instances | null) {
    if (value === this._instances) return;
    this._instances = value;
    if (this.resting) this.woke();
    if (this.collected) Node.collectChanges++;
  }

  private woke(): void {
    this.resting = false;
    restingChanges.count++;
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
