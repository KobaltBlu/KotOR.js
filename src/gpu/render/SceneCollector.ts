import { Material } from '../scene/Material';
import { Mesh } from '../scene/Mesh';
import { Node, type WalkRun } from '../scene/Node';

/** A static list being filled: entries past `count` are last frame's. */
interface StaticFill {
  key: string | number;
  list: Mesh[];
  count: number;
}

/** What one replayed run of nodes adds to the frame's lists, while nothing it was sorted by changes. */
interface CollectedRun {
  owner: SceneCollector;
  meshChanges: number;
  materialChanges: number;
  statics: { key: string | number; meshes: Mesh[] }[];
  dynamic: Mesh[];
  shadowOnly: Mesh[];
}

/**
 * Sorts a frame's visible meshes into the static lists render bundles are
 * recorded from and the list of dynamic ones. A part of the scene that stands
 * as it was is replayed by the walk as one run of nodes, and its meshes are
 * then added as they were sorted last time without looking at each: meshes
 * and materials in such a run count the changes that would sort them
 * differently (Node.collectChanges, Material.collectChanges).
 */
export class SceneCollector {
  /** Static meshes by bundle group, in the order walked. */
  readonly staticLists = new Map<string | number, Mesh[]>();
  readonly dynamic: Mesh[] = [];
  /** Meshes that only draw into the shadow maps, and cast this frame. */
  readonly shadowOnly: Mesh[] = [];
  /** Counts the frames that collected other static lists than the one before (at least one per such frame). */
  staticChanges = 0;
  private readonly fills = new Map<string | number, StaticFill>();
  /** The fill used last: a room's meshes come in a run. */
  private last: StaticFill | null = null;
  private dynamicCount = 0;
  private shadowOnlyCount = 0;

  constructor(readonly device: GPUDevice) {}

  begin(): void {
    // The lists keep their length until end(), so filling them again needs no new storage.
    for (const fill of this.fills.values()) fill.count = 0;
    this.last = null;
    this.dynamicCount = 0;
    this.shadowOnlyCount = 0;
  }

  end(): void {
    for (const fill of this.fills.values()) {
      if (fill.count === 0) {
        this.fills.delete(fill.key);
        this.staticLists.delete(fill.key);
        this.staticChanges++;
      } else if (fill.list.length !== fill.count) {
        fill.list.length = fill.count;
        this.staticChanges++;
      }
    }
    if (this.dynamic.length !== this.dynamicCount) this.dynamic.length = this.dynamicCount;
    // Whether a part casts changes from frame to frame, without its run being sorted again.
    const casters = this.shadowOnly;
    let casting = 0;
    for (let i = 0; i < this.shadowOnlyCount; i++) if (casters[i].castShadow) casters[casting++] = casters[i];
    this.shadowOnlyCount = casting;
    if (casters.length !== casting) casters.length = casting;
  }

  readonly visit = (node: Node): void => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    if (mesh.shadowOnly) {
      this.shadowOnly[this.shadowOnlyCount++] = mesh;
      return;
    }
    const material = mesh.material;
    if (!material.visible || !this.texturesOnDevice(material)) return;
    if (isBundled(mesh, material)) {
      const fill = this.fill(mesh.bundleGroup);
      if (fill.list[fill.count] !== mesh) { fill.list[fill.count] = mesh; this.staticChanges++; }
      fill.count++;
    } else {
      this.dynamic[this.dynamicCount++] = mesh;
    }
  };

  /**
   * What a cached scene walk keeps for a node: meshes are collected again
   * (one that moves walks again by itself), other nodes are not drawn. A node
   * whose world matrix is written by hand flags nothing, so it is walked.
   */
  readonly replay = (node: Node): boolean | null => {
    if (node.matrixWorldAutoUpdate !== true) return null;
    return (node as Mesh).isMesh === true;
  };

  /** Collect every node of a replayed run, as visit() would one by one. */
  readonly visitRun = (run: WalkRun): void => {
    let sorted = run.collected as CollectedRun | null;
    if (sorted === null || sorted.owner !== this || sorted.meshChanges !== Node.collectChanges || sorted.materialChanges !== Material.collectChanges) {
      sorted = run.collected = this.sort(run.nodes);
      if (sorted === null) {
        for (const node of run.nodes) this.visit(node);
        return;
      }
    }
    for (const { key, meshes } of sorted.statics) {
      const fill = this.fill(key), list = fill.list;
      let count = fill.count;
      for (let i = 0; i < meshes.length; i++, count++) {
        if (list[count] !== meshes[i]) { list[count] = meshes[i]; this.staticChanges++; }
      }
      fill.count = count;
    }
    const from = sorted.dynamic, dynamic = this.dynamic;
    let count = this.dynamicCount;
    for (let i = 0; i < from.length; i++) dynamic[count++] = from[i];
    this.dynamicCount = count;
    const casters = sorted.shadowOnly;
    for (let i = 0; i < casters.length; i++) this.shadowOnly[this.shadowOnlyCount++] = casters[i];
  };

  /** Null when a material waits for textures of this device: it is looked at every frame. */
  private sort(nodes: readonly Node[]): CollectedRun | null {
    const statics = new Map<string | number, Mesh[]>(), dynamic: Mesh[] = [], shadowOnly: Mesh[] = [];
    for (const node of nodes) {
      const mesh = node as Mesh;
      if (!mesh.isMesh) continue;
      if (mesh.shadowOnly) {
        mesh.collected = true;
        shadowOnly.push(mesh);
        continue;
      }
      const material = mesh.material;
      if (material.visible && !this.texturesOnDevice(material)) return null;
      mesh.collected = material.collected = true;
      if (!material.visible) continue;
      if (!isBundled(mesh, material)) { dynamic.push(mesh); continue; }
      const list = statics.get(mesh.bundleGroup);
      if (list) list.push(mesh);
      else statics.set(mesh.bundleGroup, [mesh]);
    }
    return {
      owner: this, meshChanges: Node.collectChanges, materialChanges: Material.collectChanges,
      statics: [...statics].map(([key, meshes]) => ({ key, meshes })), dynamic, shadowOnly,
    };
  }

  private fill(key: string | number): StaticFill {
    let fill = this.last;
    if (fill !== null && fill.key === key) return fill;
    fill = this.fills.get(key) ?? null;
    if (fill === null) {
      this.fills.set(key, fill = { key, list: [], count: 0 });
      this.staticLists.set(key, fill.list);
    }
    this.last = fill;
    return fill;
  }

  /**
   * False for a material still holding textures from another device (one
   * lost and replaced): it is skipped until its owner rebuilds it, rather
   * than failing validation every frame.
   */
  private texturesOnDevice(material: Material): boolean {
    if (material.texturesDevice === this.device && material.texturesDeviceVersion === material.textureVersion) return true;
    for (const { texture } of material.textures.values()) {
      if (texture.device !== this.device) return false;
    }
    material.texturesDevice = this.device;
    material.texturesDeviceVersion = material.textureVersion;
    return true;
  }
}

function isBundled(mesh: Mesh, material: Material): boolean {
  return mesh.static && !mesh.skin && !mesh.dangly && !mesh.instances && !material.transparent;
}
