import { Frustum, type Box3, type Sphere, type Vector3 } from "@math";

/**
 * What the planar reflections (water and glass) saw last frame: the view of
 * the camera mirrored in each reflecting plane, and the rooms those passes
 * draw (the reflecting room's VIS on top of the player's). Rooms and objects
 * off the screen stay drawn while one of these sees them, so a door behind
 * the camera still shows in the window in front of it.
 *
 * @file ReflectionViews.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ReflectionViews {
  /** The camera of a second shot drawn under the one on screen (a machinima transition), which keeps what it sees drawn too. */
  static second: { frustum: Frustum; position: Vector3 } | null = null;
  private static readonly frustums: Frustum[] = [];
  private static active = 0;
  private static readonly rooms = new Set<string | number>();

  /** How many reflection views there are. */
  static get count(): number { return this.active; }

  /** Add a copy of `frustum`. */
  static add(frustum: Frustum): void {
    (this.frustums[this.active] ??= new Frustum()).copy(frustum);
    this.active++;
  }

  /** Rooms a reflection draws. */
  static addRooms(rooms: Iterable<string | number>): void {
    for (const room of rooms) this.rooms.add(room);
  }

  /** Whether a reflection draws `room` (its objects may show in it although VIS hides the room). */
  static drawsRoom(room: string | number | undefined): boolean {
    return room !== undefined && this.rooms.has(room);
  }

  static clear(): void {
    this.active = 0;
    this.rooms.clear();
  }

  static intersectsSphere(sphere: Sphere): boolean {
    for (let i = 0; i < this.active; i++) if (this.frustums[i].intersectsSphere(sphere)) return true;
    return false;
  }

  static intersectsBox(box: Box3): boolean {
    if (this.second?.frustum.intersectsBox(box)) return true;
    for (let i = 0; i < this.active; i++) if (this.frustums[i].intersectsBox(box)) return true;
    return false;
  }
}
