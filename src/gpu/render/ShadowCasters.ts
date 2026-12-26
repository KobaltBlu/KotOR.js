import { Frustum, Sphere, WebGPUCoordinateSystem } from '@math';
import { FrustumPlanes } from './Culling';
import { MAX_SHADOW_MAPS, type ShadowMaps } from './ShadowMaps';

/** How much a caster's bounds grow before it counts as outside a map: the GPU places it in single precision. */
const SLACK = 1.001, MARGIN = 0.01;

/**
 * The frame's shadow casters per shadow map. One wholly outside a map leaves
 * no depth in it, so it is not drawn there. Those with one pipeline come
 * together: a map keeps the nearest depth, whatever the order.
 */
export class ShadowCasters<T> {
  /** Per map, per group: the casters added this frame. */
  private readonly lists: T[][][] = Array.from({ length: MAX_SHADOW_MAPS }, (): T[][] => []);
  private readonly planes = Array.from({ length: MAX_SHADOW_MAPS }, () => new FrustumPlanes());
  private readonly frustum = new Frustum();
  /** The matrix each map's planes were taken from. */
  private readonly matrices = Array.from({ length: MAX_SHADOW_MAPS }, () => ({ elements: new Float32Array(16) }));
  private maps = 0;

  /** Forget the last frame's casters and take this frame's maps. */
  begin(maps: Pick<ShadowMaps, 'count' | 'viewProjection'>): void {
    for (let map = 0; map < this.maps; map++) {
      const groups = this.lists[map];
      for (let group = 0; group < groups.length; group++) groups[group].length = 0;
    }
    this.maps = maps.count;
    for (let map = 0; map < maps.count; map++) {
      const matrix = this.matrices[map], held = matrix.elements, now = maps.viewProjection(map);
      let i = 0;
      while (i < 16 && held[i] === now[i]) i++;
      if (i === 16) continue;
      held.set(now);
      this.planes[map].set(this.frustum.setFromProjectionMatrix(matrix, WebGPUCoordinateSystem));
    }
  }

  /** True while there is a map to draw into. */
  get wanted(): boolean {
    return this.maps > 0;
  }

  private outside(map: number, bounds: Sphere): boolean {
    const center = bounds.center;
    return this.planes[map].outsideAt(center.x, center.y, center.z, bounds.radius * SLACK + MARGIN, 0) >= 0;
  }

  /**
   * List a caster in each map its world `bounds` reach, or in every map when
   * null (nothing sure is known of where it draws). `group` is a small
   * number, one per pipeline.
   */
  add(caster: T, group: number, bounds: Sphere | null): void {
    for (let map = 0; map < this.maps; map++) {
      if (bounds !== null && this.outside(map, bounds)) continue;
      const groups = this.lists[map];
      while (groups.length <= group) groups.push([]);
      groups[group].push(caster);
    }
  }

  /** A map's casters, group by group. */
  groups(map: number): readonly (readonly T[])[] {
    return this.lists[map];
  }
}
