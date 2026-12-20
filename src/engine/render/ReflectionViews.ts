import { Frustum, type Box3, type Sphere } from "@math";

/**
 * What the planar reflections (water and glass) saw last frame: the view of
 * the camera mirrored in each reflecting plane. Rooms and objects off the
 * screen stay drawn while one of these sees them, so a door behind the
 * camera still shows in the window in front of it.
 *
 * @file ReflectionViews.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ReflectionViews {
  private static readonly frustums: Frustum[] = [];
  private static active = 0;

  /** How many reflection views there are. */
  static get count(): number { return this.active; }

  /** Add a copy of `frustum`. */
  static add(frustum: Frustum): void {
    (this.frustums[this.active] ??= new Frustum()).copy(frustum);
    this.active++;
  }

  static clear(): void {
    this.active = 0;
  }

  static intersectsSphere(sphere: Sphere): boolean {
    for (let i = 0; i < this.active; i++) if (this.frustums[i].intersectsSphere(sphere)) return true;
    return false;
  }

  static intersectsBox(box: Box3): boolean {
    for (let i = 0; i < this.active; i++) if (this.frustums[i].intersectsBox(box)) return true;
    return false;
  }
}
