import { Box3, Vector3 } from "@math";
import { Mesh, type MaterialBlending, type Node } from "@gpu";
import { waterPlane, type WaterPlane } from "@engine/render/gpu/GpuPlanarReflections";

/**
 * Sea-floor layers that sit on (or just above) the water.
 *
 * Areas with a sea paint its colour on a flat plane the size of the water
 * and lay it almost flush with the surface: unk_m41aa's transparent
 * `oceanfloor` is 0.2 above its water, unk_m41ad's opaque one 0.5 above.
 * Drawn as built, the layer covers the water: an opaque one wins the depth
 * test outright, a transparent one wins or loses the back-to-front sort
 * depending on where the camera stands. Either way the water's surface
 * (its reflection, waves and glints) is lost.
 *
 * With Water Reflections on, such a layer is drawn as what it stands for,
 * the floor under the water: first in the transparent pass (after every
 * opaque surface, before any water), writing no depth, so the water always
 * draws over it and measures its depth to the real ground below. With it
 * off the layer draws as authored, the way the original game draws it.
 *
 * @file GpuWaterUnderlays.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** A layer at most this thick counts as flat. */
const FLAT = 0.05;
/** How far above the water a layer may lie and still be its floor. */
const MAX_ABOVE = 1.0;
/** How far below: a layer deeper than this already draws under the water. */
const MAX_BELOW = 0.5;
/**
 * The share of the water's footprint a layer must cover (decals and wave
 * sprites cover far less), and of its own footprint that must lie over that
 * water (a floor round a pool covers the pool but mostly lies beside it).
 */
const MIN_COVER = 0.5;
/** Water steeper than this (normal z) is not a sea level. */
const MIN_LEVEL_NORMAL = 0.98;
/** Transparent-pass order of underlays: before everything else in it. */
export const UNDERLAY_RENDER_ORDER = -1;

export interface WaterArea {
  plane: WaterPlane;
  /** World bounds. */
  box: Box3;
}

export interface LayerCandidate {
  /** World bounds. */
  box: Box3;
}

/** The height of `plane` above (x, y), or null when it is not a level-ish plane. */
function planeHeight(plane: WaterPlane, x: number, y: number): number | null {
  const n = plane.normal;
  if (n.z < MIN_LEVEL_NORMAL) return null;
  return -(n.x * x + n.y * y + plane.constant) / n.z;
}

function footprint(box: Box3): number {
  return Math.max(0, box.max.x - box.min.x) * Math.max(0, box.max.y - box.min.y);
}

function overlap(a: Box3, b: Box3): number {
  const w = Math.min(a.max.x, b.max.x) - Math.max(a.min.x, b.min.x);
  const h = Math.min(a.max.y, b.max.y) - Math.max(a.min.y, b.min.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * Whether `layer` is the floor painted under one of `waters`: flat, within
 * MAX_BELOW below to MAX_ABOVE above the water, and covering at least
 * MIN_COVER of that water's footprint while lying MIN_COVER over it.
 */
export function isWaterUnderlay(layer: LayerCandidate, waters: readonly WaterArea[]): boolean {
  const box = layer.box;
  if (box.isEmpty() || box.max.z - box.min.z > FLAT) return false;
  const cx = (box.min.x + box.max.x) / 2, cy = (box.min.y + box.max.y) / 2, z = (box.min.z + box.max.z) / 2;
  for (const water of waters) {
    const level = planeHeight(water.plane, cx, cy);
    if (level === null) continue;
    const above = z - level;
    if (above > MAX_ABOVE || above < -MAX_BELOW) continue;
    const waterArea = footprint(water.box), layerArea = footprint(box);
    if (waterArea <= 0 || layerArea <= 0) continue;
    const shared = overlap(box, water.box);
    if (shared / waterArea >= MIN_COVER && shared / layerArea >= MIN_COVER) return true;
  }
  return false;
}

/** How a layer draws as authored, to put back when underlays are turned off. */
export interface AuthoredDraw {
  transparent: boolean;
  blending: MaterialBlending;
  depthWrite: boolean;
  renderOrder: number;
}

/** Make `mesh` draw as a floor under the water (see the file comment); returns how it drew before. */
export function drawAsUnderlay(mesh: Mesh): AuthoredDraw {
  const material = mesh.material;
  const authored: AuthoredDraw = {
    transparent: material.transparent,
    blending: material.blending,
    depthWrite: material.depthWrite,
    renderOrder: mesh.renderOrder,
  };
  if (!material.transparent) {
    // Opaque as authored: keep it opaque in colour, just later and depthless.
    material.blending = 'none';
    material.transparent = true;
  }
  material.depthWrite = false;
  material.markStateChanged();
  mesh.renderOrder = UNDERLAY_RENDER_ORDER;
  return authored;
}

/** Put back what drawAsUnderlay changed. */
export function restoreAuthored(mesh: Mesh, authored: AuthoredDraw): void {
  const material = mesh.material;
  material.transparent = authored.transparent;
  material.blending = authored.blending;
  material.depthWrite = authored.depthWrite;
  material.markStateChanged();
  mesh.renderOrder = authored.renderOrder;
}

interface TrackedLayer extends LayerCandidate { mesh: Mesh }

interface Underlay { mesh: Mesh; authored: AuthoredDraw | null }

/**
 * Tracks each built room's water and flat layers, and finds the layers that
 * are a floor under some room's water. Rooms build in any order and a floor
 * may sit in another room than its water, so every room added checks the
 * layers seen so far against the water seen so far. The floors found draw as
 * underlays only while `enabled` (the Water Reflections option).
 */
export class GpuWaterUnderlays {
  private readonly waters: WaterArea[] = [];
  private readonly layers: TrackedLayer[] = [];
  private readonly found: Underlay[] = [];
  private _enabled = false;

  get enabled(): boolean { return this._enabled; }
  set enabled(on: boolean) {
    if (on === this._enabled) return;
    this._enabled = on;
    for (const underlay of this.found) this.apply(underlay);
  }

  /** The sea floors found, whether or not they draw as underlays now. */
  get underlays(): Mesh[] { return this.found.map((u) => u.mesh); }

  addRoom(group: Node): void {
    group.updateMatrixWorld(true);
    group.traverse((node) => {
      if (!(node instanceof Mesh) || !node.static) return;
      const geometry = node.geometry;
      if (!geometry.hasAttribute('position')) return;
      const box = (geometry.boundingBox ?? geometry.computeBoundingBox()).clone().applyMatrix4(node.matrixWorld);
      if (box.isEmpty()) return;
      const material = node.material;
      if (material.defines.USE_WATER) {
        const points: Vector3[] = [];
        geometry.forEachPosition((v) => { points.push(v.clone().applyMatrix4(node.matrixWorld)); });
        const plane = waterPlane(points);
        if (plane) this.waters.push({ plane, box });
        return;
      }
      if (material.backdrop || box.max.z - box.min.z > FLAT) return;
      this.layers.push({ mesh: node, box });
    });
    this.resolve();
  }

  clear(): void {
    this.waters.length = 0;
    this.layers.length = 0;
    this.found.length = 0;
  }

  private resolve(): void {
    if (!this.waters.length) return;
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const layer = this.layers[i];
      if (!isWaterUnderlay(layer, this.waters)) continue;
      const underlay: Underlay = { mesh: layer.mesh, authored: null };
      this.found.push(underlay);
      this.apply(underlay);
      this.layers.splice(i, 1);
    }
  }

  private apply(underlay: Underlay): void {
    if (this._enabled && !underlay.authored) {
      underlay.authored = drawAsUnderlay(underlay.mesh);
    } else if (!this._enabled && underlay.authored) {
      restoreAuthored(underlay.mesh, underlay.authored);
      underlay.authored = null;
    }
  }
}
