import { Box3, Matrix4, Vector3, type Frustum } from "@math";
import { Mesh, type Node } from "@gpu";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import type { BoundAnimation } from "@engine/odyssey/BoundAnimation";
import { resolveFrameCursor } from "@engine/odyssey/resolveFrameCursor";

/** What the culling reads of a key: its time and value, and a curved key's value and handles. */
interface PathFrame {
  time: number;
  x?: number; y?: number; z?: number;
  isBezier?: boolean;
  a?: { x?: number; y?: number; z?: number };
  b?: { x?: number; y?: number; z?: number };
  c?: { x?: number; y?: number; z?: number };
}

/** What the culling reads of an animated node. */
type PathNode = Node & {
  controllers?: Map<number, { data: PathFrame[] }>;
  light?: unknown;
  emitter?: unknown;
  animMesh?: unknown;
};

/** One part's path: a world box per key segment (or one box for a part that stays put). */
interface PartPath {
  /** The position keys the segments follow; null for a single box. */
  keys: PathFrame[] | null;
  boxes: Box3[];
}

const TRANSFORM_TYPES = new Set<number>([OdysseyModelControllerType.Position, OdysseyModelControllerType.Orientation, OdysseyModelControllerType.Scale]);

const _point = new Vector3();
const _inverse = new Matrix4();
const _relative = new Matrix4();
const _corner = new Vector3();

/**
 * Leaves out of a looping room animation (sky traffic, distant machinery)
 * the parts that cannot be seen this frame.
 *
 * Each animated part's path is bounded once, in world space, one box per
 * pair of neighbouring position keys: their values (a bezier key's control
 * points too, so the curve between them stays inside), grown by the part's
 * meshes' reach from its pivot (which covers any rotation). Every sample
 * between two keys lies in that box, so a part whose current box is outside
 * the camera's frustum is not on screen and is not sampled.
 *
 * Only parts that cannot be seen any other way are ever skipped: a parent
 * that holds still, no scale keys, and no moving parts, lights, emitters or
 * shadow casters beneath them.
 */
export class AnimatorPathCulling {
  /** Debug switch: off samples every part, as before. */
  static enabled = true;

  private readonly paths: (PartPath | null)[];
  private readonly cursors: Int32Array;
  /** Parts this culling hid (and so shows again); others' visibility is left alone. */
  private readonly hid: Uint8Array;
  /** The model's world matrix the boxes were built against. */
  private readonly built = new Float64Array(16);
  private frustum: Frustum | null = null;
  /** Parts skipped since the last {@link prepare}. */
  skipped = 0;

  constructor(private readonly model: Node, readonly bound: BoundAnimation) {
    this.paths = new Array(bound.nodes.length).fill(null);
    this.cursors = new Int32Array(bound.nodes.length);
    this.hid = new Uint8Array(bound.nodes.length);
    this.build();
  }

  /** Whether any part can ever be skipped. */
  get cullable(): boolean {
    return this.paths.some((path) => path !== null);
  }

  /** Parts that can be skipped. */
  get cullableCount(): number {
    return this.paths.reduce((n, path) => n + (path ? 1 : 0), 0);
  }

  /** Cull against `frustum` this frame (null: skip nothing, as when something else may see the parts). */
  prepare(frustum: Frustum | null): void {
    const m = this.model.matrixWorld.elements;
    for (let i = 0; i < 16; i++) {
      if (m[i] !== this.built[i]) { this.build(); break; }
    }
    this.frustum = frustum;
    this.skipped = 0;
  }

  /**
   * Whether part `index` is out of view at `elapsed` seconds into the loop.
   * A skipped part is hidden too, so the world update and the draw walk pass
   * it by; it is shown again (catching its matrices up) once it is sampled.
   */
  skip(index: number, elapsed: number): boolean {
    const frustum = this.frustum, path = this.paths[index];
    let out = false;
    if (frustum !== null && path !== null) {
      let box = path.boxes[0];
      if (path.keys !== null) {
        const k = resolveFrameCursor(path.keys as never, elapsed, this.cursors[index]);
        this.cursors[index] = k;
        box = path.boxes[Math.min(k, path.boxes.length - 1)];
      }
      out = !frustum.intersectsBox(box);
    }
    const target = this.bound.nodes[index].target as unknown as Node | undefined;
    if (out) {
      this.skipped++;
      if (target && target.visible) { target.visible = false; this.hid[index] = 1; }
    } else if (this.hid[index] === 1) {
      this.hid[index] = 0;
      if (target) target.visible = true;
    }
    return out;
  }

  /** Show every part this culling hid. */
  release(): void {
    for (let i = 0; i < this.hid.length; i++) {
      if (this.hid[i] !== 1) continue;
      this.hid[i] = 0;
      const target = this.bound.nodes[i].target as unknown as Node | undefined;
      if (target) target.visible = true;
    }
  }

  private build(): void {
    this.release();
    this.built.set(this.model.matrixWorld.elements);
    // Parts that move: a single key sets the same pose every frame, so it holds still.
    const moving = new Set<Node>();
    for (const node of this.bound.nodes) {
      if (node.target && node.controllers.some((bc) => TRANSFORM_TYPES.has(bc.controller.type) && bc.controller.data.length > 1)) {
        moving.add(node.target as unknown as Node);
      }
    }
    for (let i = 0; i < this.bound.nodes.length; i++) {
      const node = this.bound.nodes[i];
      const controllers = node.controllers.map((bc) => bc.controller as unknown as { type: number; data: PathFrame[] });
      this.paths[i] = this.path(node.target as unknown as PathNode | undefined, controllers, moving);
      this.cursors[i] = 0;
    }
  }

  private path(target: PathNode | undefined, controllers: { type: number; data: PathFrame[] }[], moving: Set<Node>): PartPath | null {
    if (!target || target === this.model || !target.parent || !moving.has(target)) return null;
    if (controllers.some((c) => c.type === OdysseyModelControllerType.Scale)) return null;
    // The parent chain must hold still for the path to stay where it was bounded.
    for (let up = target.parent; up && up !== this.model; up = up.parent) {
      if (moving.has(up)) return null;
    }
    const reach = this.reach(target, moving);
    if (reach === null) return null;
    const grow = reach * target.matrixWorld.getMaxScaleOnAxis();
    const parent = target.parent.matrixWorld;

    const position = controllers.find((c) => c.type === OdysseyModelControllerType.Position);
    if (!position || position.data.length < 2) {
      // The pivot stays put: one box around where it stands.
      const local = new Box3().expandByPoint(_point.copy(target.position));
      return { keys: null, boxes: [worldBox(local, parent, grow)] };
    }
    const base = target.controllers?.get(OdysseyModelControllerType.Position)?.data[0];
    const keys = position.data;
    const boxes: Box3[] = [];
    for (let k = 0; k < keys.length; k++) {
      // Segment k runs from key k to key k + 1; past the last key, the last segment holds.
      const from = Math.min(k, keys.length - 2);
      const local = new Box3();
      keyPoints(keys[from], base, local);
      keyPoints(keys[from + 1], base, local);
      boxes.push(worldBox(local, parent, grow));
    }
    return { keys, boxes };
  }

  /** The farthest any of the part's meshes reaches from its pivot, in its own space; null when it must always be sampled. */
  private reach(target: PathNode, moving: Set<Node>): number | null {
    let reach = 0;
    let ok = true;
    _inverse.copy(target.matrixWorld).invert();
    target.traverse((child: Node) => {
      if (!ok) return;
      const n = child as PathNode;
      // An animated mesh may reach farther than the shape it is in now.
      if (n.light || n.emitter || n.animMesh) { ok = false; return; }
      if (child !== target && moving.has(child)) { ok = false; return; }
      if (!(child instanceof Mesh)) return;
      if (child.castShadow) { ok = false; return; }
      const sphere = child.geometry.boundingSphere ?? child.geometry.computeBoundingSphere();
      if (!(sphere.radius >= 0)) { ok = false; return; }
      _relative.multiplyMatrices(_inverse, child.matrixWorld);
      _point.copy(sphere.center).applyMatrix4(_relative);
      reach = Math.max(reach, _point.length() + sphere.radius * _relative.getMaxScaleOnAxis());
    });
    return ok ? reach : null;
  }
}

/** Grow `box` (the parent's space) by every point a key can put the pivot on. */
function keyPoints(f: PathFrame, base: { x?: number; y?: number; z?: number } | undefined, box: Box3): void {
  const bx = base?.x ?? 0, by = base?.y ?? 0, bz = base?.z ?? 0;
  const add = (x = 0, y = 0, z = 0): void => { box.expandByPoint(_point.set(bx + x, by + y, bz + z)); };
  add(f.x, f.y, f.z);
  if (f.isBezier && f.a) {
    const a = f.a, b = f.b ?? {}, c = f.c ?? {};
    const ax = a.x ?? 0, ay = a.y ?? 0, az = a.z ?? 0;
    add(ax, ay, az);
    add(ax + (b.x ?? 0), ay + (b.y ?? 0), az + (b.z ?? 0));
    add(ax + (c.x ?? 0), ay + (c.y ?? 0), az + (c.z ?? 0));
  }
}

/** A box in the parent's space as a world box, grown by `grow`. */
function worldBox(local: Box3, parent: Matrix4, grow: number): Box3 {
  const world = new Box3();
  for (let i = 0; i < 8; i++) {
    _corner.set(i & 1 ? local.max.x : local.min.x, i & 2 ? local.max.y : local.min.y, i & 4 ? local.max.z : local.min.z).applyMatrix4(parent);
    world.expandByPoint(_corner);
  }
  return world.expandByScalar(grow);
}
