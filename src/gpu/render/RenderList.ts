/** The passes a scene's see-through draws go in: the scene and its objects, then all particles, then lightsaber blades. */
export enum DrawLayer {
  SCENE = 0,
  PARTICLES = 1,
  BLADES = 2,
}

/** Where a see-through draw comes among the others, before its distance counts. */
export interface DrawOrder {
  layer: DrawLayer;
  /** The owner's fade: solid objects (1) draw before fading ones. */
  fade: number;
  /** Drawn after the rest of its layer and fade: effect models, and particles that add light. */
  late: boolean;
  /** Draws of one owner are ordered by `rank` alone among themselves; null for none. */
  group: object | null;
  rank: number;
}

const PLAIN_ORDER: DrawOrder = Object.freeze({ layer: DrawLayer.SCENE, fade: 1, late: false, group: null, rank: 0 });

/** What the sort needs from a draw. */
export interface SortableItem {
  renderOrder: number;
  /** Left out for a plain part of the scene. */
  order?: DrawOrder | null;
  /** Pipeline id (feature bitmask / cache index); groups draws by pipeline. */
  pipelineId: number;
  /** Material id; groups draws that share bind group 2. */
  materialId: number;
  /** View-space distance from the camera. */
  depth: number;
}

/** Opaque: state changes first (pipeline, material), then front-to-back for early-Z. */
export function compareOpaque(a: SortableItem, b: SortableItem): number {
  return a.renderOrder - b.renderOrder || a.pipelineId - b.pipelineId || a.materialId - b.materialId || a.depth - b.depth;
}

/** Transparent: by layer, fade and lateness, then back-to-front so blending composes correctly. */
export function compareTransparent(a: SortableItem, b: SortableItem): number {
  const p = a.order ?? PLAIN_ORDER, q = b.order ?? PLAIN_ORDER;
  return a.renderOrder - b.renderOrder || p.layer - q.layer || q.fade - p.fade || Number(p.late) - Number(q.late)
    || b.depth - a.depth || a.pipelineId - b.pipelineId || a.materialId - b.materialId;
}

/**
 * Sort see-through draws in place. Draws of one group then swap places among
 * themselves to follow their ranks, whatever put them in those places.
 */
export function sortTransparent<T extends SortableItem>(items: T[]): T[] {
  items.sort(compareTransparent);
  const groups = new Map<object, number[]>();
  items.forEach((item, i) => {
    const group = item.order?.group;
    if (!group) return;
    const places = groups.get(group);
    if (places) places.push(i);
    else groups.set(group, [i]);
  });
  for (const places of groups.values()) {
    if (places.length < 2) continue;
    const ranked = places.map((i) => items[i]).sort((a, b) => a.order!.rank - b.order!.rank);
    places.forEach((i, n) => { items[i] = ranked[n]; });
  }
  return items;
}

/**
 * Per-frame opaque/transparent draw lists. Items are pooled by the caller;
 * clear() keeps the arrays' capacity.
 */
export class RenderList<T extends SortableItem = SortableItem> {
  readonly opaque: T[] = [];
  readonly transparent: T[] = [];

  clear(): void {
    this.opaque.length = 0;
    this.transparent.length = 0;
  }

  push(item: T, transparent: boolean): void {
    (transparent ? this.transparent : this.opaque).push(item);
  }

  sort(): this {
    this.opaque.sort(compareOpaque);
    sortTransparent(this.transparent);
    return this;
  }

  get length(): number {
    return this.opaque.length + this.transparent.length;
  }
}

/** FNV-1a hash of a string to a 32-bit id (material/pipeline ids from keys). */
export function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) h = Math.imul(h ^ value.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * Sort distance for a draw whose bounds are a sphere. A mesh that surrounds
 * the camera (a star dome around a cockpit) is seen from inside, so it sorts
 * by its far side: it draws behind the ships, planets and windows it
 * encloses instead of over them.
 */
export function boundsSortDepth(centerDistance: number, radius: number): number {
  return centerDistance < radius ? centerDistance + radius : centerDistance;
}
