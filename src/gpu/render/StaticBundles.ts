import { Box3, Sphere, Vector3, type Frustum } from '@math';
import { Geometry } from '../scene/Geometry';
import { Material } from '../scene/Material';
import type { Mesh, MeshTopology } from '../scene/Mesh';
import { worldBoundingSphere } from './Culling';

/** What a bundle group needs from the renderer to record its draws. */
export interface BundleRecorder {
  /** Per-mesh draw-state token; a new value means the bundle must be re-recorded. */
  drawToken(mesh: Mesh): object | null;
  /**
   * The settings every draw state shares (target formats, shadows): while it
   * and the meshes stand, so do their tokens. Without it, every token is
   * asked for every frame.
   */
  drawFormat?(): string;
  /** Material storage slot, staging data changes. */
  materialIndex(mesh: Mesh): number;
  /** Keep the mesh's geometry buffers current (in-place data edits). */
  touchGeometry(mesh: Mesh): void;
  /** Local bounding sphere of the mesh's geometry. */
  localSphere(mesh: Mesh): Sphere;
  /** Stage ObjectData for a static mesh. */
  writeObject(index: number, mesh: Mesh, worldSphere: Sphere, materialIndex: number): void;
  /** Sort key so recorded draws share pipeline/material state. */
  sortKey(mesh: Mesh): number;
  createEncoder(label: string): GPURenderBundleEncoder;
  /**
   * Record one draw; 'pending' when its pipeline is still compiling. With a
   * `variant`, the draw for that alternate pass (see recordVariant).
   */
  recordDraw(encoder: GPURenderBundleEncoder, mesh: Mesh, objectIndex: number, variant?: string): 'drawn' | 'pending' | 'skipped';
}

/** A group's bundle for one alternate pass, recorded only when asked for. */
interface VariantBundle {
  bundle: GPURenderBundle | null;
  drawCount: number;
  tokens: (object | null)[];
  dirty: boolean;
  pending: number;
  recordedWith: unknown[];
}

/** What a mesh was last found to be drawn from. */
interface SyncedMesh {
  mesh: Mesh;
  staticVersion: number;
  material: Material;
  geometry: Geometry;
  topology: MeshTopology;
  overlay: boolean;
}

interface BundleGroup {
  key: string | number;
  meshes: Mesh[];
  staticVersions: number[];
  /** The meshes as the last full pass of sync() saw them. */
  synced: SyncedMesh[];
  tokens: (object | null)[];
  firstObject: number;
  bundle: GPURenderBundle | null;
  drawCount: number;
  /** Re-record next sync (pending pipelines, invalidated state). */
  dirty: boolean;
  /** Draws left out of the last recording because their pipeline was compiling. */
  pending: number;
  readonly sphere: Sphere;
  /** Alternate-pass bundles by variant name. */
  readonly variants: Map<string, VariantBundle>;
}

const _box = new Box3();
const _sphere = new Sphere();
const _min = new Vector3();
const _max = new Vector3();

/**
 * Render bundles for static opaque meshes, one per `mesh.bundleGroup` (e.g.
 * per VIS room). Static meshes own a persistent prefix of the ObjectData
 * buffer written only when the static set changes, so a frame with no static
 * changes costs a few compares per mesh plus one executeBundles call.
 *
 * Membership changes reassign the whole prefix and re-record every bundle;
 * static sets are expected to change only at load time.
 */
export class StaticBundles {
  private groups = new Map<string | number, BundleGroup>();
  /** Objects in the static prefix. */
  staticCount = 0;
  /** Bumped when the prefix is rewritten; the renderer uploads [0, staticCount). */
  prefixVersion = 0;
  /** Last frame's executed bundles/draws. */
  executedBundles = 0;
  executedDraws = 0;
  /** Static draws whose pipeline is still compiling (as of the last record). */
  pendingDraws = 0;
  private recordedWith: unknown[] = [];
  private geometryChanges = -1;
  private materialChanges = -1;
  private materialDataChanges = -1;
  /** drawFormat() as of the last full pass; null while one must follow (new groups, a mesh that can't be drawn). */
  private syncedFormat: string | null = null;

  /**
   * Bring groups in line with this frame's static meshes. Returns true if the
   * static prefix was reassigned (the caller must upload it).
   */
  sync(lists: ReadonlyMap<string | number, readonly Mesh[]>, recorder: BundleRecorder): boolean {
    const format = recorder.drawFormat?.() ?? null;
    if (format !== null && format === this.syncedFormat && this.geometryChanges === Geometry.bundledChanges && this.materialChanges === Material.bundledChanges && this.holds(lists)) {
      if (this.materialDataChanges !== Material.bundledDataChanges) {
        this.materialDataChanges = Material.bundledDataChanges;
        for (const group of this.groups.values()) for (const mesh of group.meshes) recorder.materialIndex(mesh);
      }
      return false;
    }
    this.geometryChanges = Geometry.bundledChanges;
    this.materialChanges = Material.bundledChanges;
    this.materialDataChanges = Material.bundledDataChanges;
    let changed = lists.size !== this.groups.size;
    let drawable = true;
    for (const [key, meshes] of lists) {
      const group = this.groups.get(key);
      if (!group || group.meshes.length !== meshes.length) { changed = true; continue; }
      for (let i = 0; i < meshes.length; i++) {
        const mesh = meshes[i];
        recorder.materialIndex(mesh);
        recorder.touchGeometry(mesh);
        if (group.meshes[i] !== mesh || group.staticVersions[i] !== mesh.staticVersion) { changed = true; continue; }
        const token = recorder.drawToken(mesh);
        if (token === null) drawable = false;
        if (group.tokens[i] !== token) group.dirty = true;
        group.synced[i] = syncedMesh(mesh);
      }
    }
    // A mesh that can't be drawn is tried again every frame, and so are new groups once.
    this.syncedFormat = !changed && drawable ? format : null;
    if (!changed) return false;
    this.rebuild(lists, recorder);
    return true;
  }

  /** Whether the lists hold the meshes of the last full pass, each drawn from what it was. */
  private holds(lists: ReadonlyMap<string | number, readonly Mesh[]>): boolean {
    if (lists.size !== this.groups.size) return false;
    for (const [key, meshes] of lists) {
      const synced = this.groups.get(key)?.synced;
      if (!synced || synced.length !== meshes.length) return false;
      for (let i = 0; i < meshes.length; i++) {
        const mesh = meshes[i], was = synced[i];
        if (was.mesh !== mesh || was.staticVersion !== mesh.staticVersion || was.material !== mesh.material || was.geometry !== mesh.geometry
          || was.topology !== mesh.topology || was.overlay !== mesh.overlay) return false;
      }
    }
    return true;
  }

  /**
   * Re-record bundles that are dirty or were recorded against other shared
   * resources (frame bind group, buffer generations, target formats).
   */
  record(recorder: BundleRecorder, dependencies: readonly unknown[]): void {
    const last = this.recordedWith;
    let stale = dependencies.length !== last.length;
    for (let i = 0; !stale && i < dependencies.length; i++) stale = dependencies[i] !== last[i];
    if (stale) this.recordedWith = [...dependencies];
    for (const group of this.groups.values()) {
      if (!stale && !group.dirty && group.bundle) continue;
      const encoder = recorder.createEncoder(`bundle:${group.key}`);
      let drawn = 0;
      let pending = 0;
      const order = group.meshes.map((mesh, i) => ({ mesh, index: group.firstObject + i, key: recorder.sortKey(mesh) }));
      order.sort((a, b) => a.key - b.key);
      for (const { mesh, index } of order) {
        const result = recorder.recordDraw(encoder, mesh, index);
        if (result === 'drawn') drawn++;
        else if (result === 'pending') pending++;
      }
      group.bundle = encoder.finish({ label: `bundle:${group.key}` });
      group.drawCount = drawn;
      group.tokens = group.meshes.map((mesh) => recorder.drawToken(mesh));
      group.pending = pending;
      group.dirty = pending > 0;
    }
    let pendingDraws = 0;
    for (const group of this.groups.values()) pendingDraws += group.pending;
    this.pendingDraws = pendingDraws;
  }

  /**
   * Record (when stale) the bundles of an alternate pass, `variant`, for the
   * groups in `filter`: the same meshes drawn another way (another pipeline
   * per mesh), for a pass that needs them only some frames. A variant bundle
   * is re-recorded when the group's main bundle was, when its own draws were
   * still compiling, or when `dependencies` change.
   */
  recordVariant(variant: string, recorder: BundleRecorder, dependencies: readonly unknown[], filter?: ReadonlySet<string | number>): void {
    for (const group of this.groups.values()) {
      if (filter && !filter.has(group.key)) continue;
      let entry = group.variants.get(variant);
      const stale = !entry || entry.dirty || !entry.bundle
        || entry.tokens.length !== group.tokens.length || entry.tokens.some((t, i) => t !== group.tokens[i])
        || dependencies.length !== entry.recordedWith.length || dependencies.some((d, i) => d !== entry!.recordedWith[i]);
      if (!stale) continue;
      const encoder = recorder.createEncoder(`bundle:${group.key}:${variant}`);
      let drawn = 0;
      let pending = 0;
      const order = group.meshes.map((mesh, i) => ({ mesh, index: group.firstObject + i, key: recorder.sortKey(mesh) }));
      order.sort((a, b) => a.key - b.key);
      for (const { mesh, index } of order) {
        const result = recorder.recordDraw(encoder, mesh, index, variant);
        if (result === 'drawn') drawn++;
        else if (result === 'pending') pending++;
      }
      entry = { bundle: encoder.finish({ label: `bundle:${group.key}:${variant}` }), drawCount: drawn, tokens: [...group.tokens], dirty: pending > 0, pending, recordedWith: [...dependencies] };
      group.variants.set(variant, entry);
    }
  }

  /** An alternate pass's recorded bundles for the visible groups (as visible()). */
  visibleVariant(variant: string, frustum: Frustum, filter?: ReadonlySet<string | number>): GPURenderBundle[] {
    const result: GPURenderBundle[] = [];
    for (const group of this.groups.values()) {
      if (filter && !filter.has(group.key)) continue;
      const entry = group.variants.get(variant);
      if (!entry?.bundle || entry.drawCount === 0) continue;
      if (group.sphere.radius >= 0 && !frustum.intersectsSphere(group.sphere)) continue;
      result.push(entry.bundle);
    }
    return result;
  }

  /** Bundles whose group bounds intersect the frustum (and pass the optional filter). */
  visible(frustum: Frustum, filter?: ReadonlySet<string | number>): GPURenderBundle[] {
    const result: GPURenderBundle[] = [];
    let draws = 0;
    for (const group of this.groups.values()) {
      if (!group.bundle || group.drawCount === 0) continue;
      if (filter && !filter.has(group.key)) continue;
      if (group.sphere.radius >= 0 && !frustum.intersectsSphere(group.sphere)) continue;
      result.push(group.bundle);
      draws += group.drawCount;
    }
    this.executedBundles = result.length;
    this.executedDraws = draws;
    return result;
  }

  get groupCount(): number {
    return this.groups.size;
  }

  clear(): void {
    this.groups.clear();
    this.syncedFormat = null;
    this.staticCount = 0;
    this.prefixVersion++;
  }

  private rebuild(lists: ReadonlyMap<string | number, readonly Mesh[]>, recorder: BundleRecorder): void {
    const groups = new Map<string | number, BundleGroup>();
    let next = 0;
    for (const [key, meshes] of lists) {
      if (meshes.length === 0) continue;
      const group: BundleGroup = {
        key,
        meshes: [...meshes],
        staticVersions: meshes.map((m) => m.staticVersion),
        synced: [],
        tokens: [],
        firstObject: next,
        bundle: null,
        drawCount: 0,
        dirty: true,
        pending: 0,
        sphere: new Sphere(),
        variants: new Map(),
      };
      _box.makeEmpty();
      for (const mesh of meshes) {
        const world = worldBoundingSphere(recorder.localSphere(mesh), mesh.matrixWorld, _sphere);
        recorder.writeObject(next++, mesh, world, recorder.materialIndex(mesh));
        if (world.radius < 0) continue;
        _box.expandByPoint(_min.copy(world.center).subScalar(world.radius));
        _box.expandByPoint(_max.copy(world.center).addScalar(world.radius));
      }
      if (_box.isEmpty()) group.sphere.radius = -1;
      else {
        _box.getCenter(group.sphere.center);
        group.sphere.radius = _box.min.distanceTo(_box.max) / 2;
      }
      groups.set(key, group);
    }
    this.groups = groups;
    this.staticCount = next;
    this.prefixVersion++;
  }
}

/** Note what a mesh is drawn from; changes to it count from here on. */
function syncedMesh(mesh: Mesh): SyncedMesh {
  const { staticVersion, material, geometry, topology, overlay } = mesh;
  material.bundled = geometry.bundled = true;
  return { mesh, staticVersion, material, geometry, topology, overlay };
}
