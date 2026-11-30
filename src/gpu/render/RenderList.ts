/** What the sort needs from a draw. */
export interface SortableItem {
  renderOrder: number;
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

/** Transparent: back-to-front so blending composes correctly. */
export function compareTransparent(a: SortableItem, b: SortableItem): number {
  return a.renderOrder - b.renderOrder || b.depth - a.depth || a.pipelineId - b.pipelineId || a.materialId - b.materialId;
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
    this.transparent.sort(compareTransparent);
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
