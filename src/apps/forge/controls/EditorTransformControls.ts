import { Matrix4, Plane, Quaternion, Ray, Vector2, Vector3 } from "@math";
import * as KotOR from "@apps/forge/KotOR";

export type TransformMode = 'translate' | 'rotate' | 'scale';
export type TransformSpace = 'world' | 'local';

interface Vec3Like { x: number; y: number; z: number }
interface MatrixLike { elements: ArrayLike<number> }

/** What the handle moves: an editor scene node (position / quaternion / scale under a parent). */
export interface TransformTarget {
  position: Vec3Like & { set(x: number, y: number, z: number): unknown };
  quaternion: Vec3Like & { w: number; set(x: number, y: number, z: number, w: number): unknown };
  scale: Vec3Like & { set(x: number, y: number, z: number): unknown };
  parent: { matrixWorld: MatrixLike } | null;
  matrixWorld: MatrixLike;
  updateWorldMatrix(updateParents: boolean, updateChildren: boolean): void;
}

/** The viewing camera: perspective, with world and projection matrices. */
export interface TransformCamera {
  matrixWorld: MatrixLike;
  matrixWorldInverse: MatrixLike;
  projectionMatrix: MatrixLike;
  projectionMatrixInverse: MatrixLike;
  fov?: number;
  isPerspectiveCamera?: boolean;
  isOrthographicCamera?: boolean;
  updateMatrixWorld(force?: boolean): void;
}

export interface TransformControlsEvent { type: string; value?: unknown; target: EditorTransformControls }
type Listener = (event: TransformControlsEvent) => void;

/** Pixels from a handle's line within which the pointer grabs it. */
const GRAB_PIXELS = 10;

const _m = new Matrix4();
const _m2 = new Matrix4();
const _v = new Vector3();
const _v2 = new Vector3();
const _q = new Quaternion();
const _scaleTmp = new Vector3();

function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function insidePolygon(px: number, py: number, poly: Vector2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > py) !== (b.y > py) && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * The editor's move / rotate / scale handle input: hover highlights the
 * part under the pointer, a left drag on it transforms the attached object
 * (with optional snapping). Drawing is the WebGPU viewport's, from the
 * same shapes this hit-tests.
 */
export class EditorTransformControls {
  object: TransformTarget | undefined = undefined;
  enabled = true;
  mode: TransformMode = 'translate';
  space: TransformSpace = 'world';
  size = 1;
  /** The part under the pointer or being dragged ('X', 'XY', 'E', ...). */
  axis: string | null = null;
  dragging = false;
  showX = true;
  showY = true;
  showZ = true;
  translationSnap: number | null = null;
  rotationSnap: number | null = null;

  private readonly listeners = new Map<string, Set<Listener>>();
  private readonly helper = { visible: false };
  private pointerId = -1;

  // Drag state.
  private readonly startWorldPosition = new Vector3();
  private readonly startWorldQuaternion = new Quaternion();
  private readonly startScale = new Vector3();
  private readonly parentInverse = new Matrix4();
  private readonly parentQuaternionInverse = new Quaternion();
  private readonly dragAxis = new Vector3();
  private readonly dragPlane = new Plane();
  private readonly dragStart = new Vector3();
  private startAngle = 0;
  private angle = 0;

  private readonly onPointerDown = (e: PointerEvent): void => this.pointerDown(e);
  private readonly onPointerMove = (e: PointerEvent): void => this.pointerMove(e);
  private readonly onPointerUp = (e: PointerEvent): void => this.pointerUp(e);

  constructor(public camera: TransformCamera, private readonly element: HTMLElement) {
    element.addEventListener('pointerdown', this.onPointerDown);
    element.addEventListener('pointermove', this.onPointerMove);
    element.addEventListener('pointerup', this.onPointerUp);
    element.addEventListener('pointercancel', this.onPointerUp);
  }

  dispose(): void {
    this.element.removeEventListener('pointerdown', this.onPointerDown);
    this.element.removeEventListener('pointermove', this.onPointerMove);
    this.element.removeEventListener('pointerup', this.onPointerUp);
    this.element.removeEventListener('pointercancel', this.onPointerUp);
    this.listeners.clear();
  }

  /** Visibility of the handle (shown on attach, hidden on detach). */
  getHelper(): { visible: boolean } {
    return this.helper;
  }

  attach(object: TransformTarget): this {
    this.object = object;
    this.helper.visible = true;
    this.emit('change');
    return this;
  }

  detach(): this {
    if (this.dragging) this.endDrag();
    this.object = undefined;
    this.axis = null;
    this.helper.visible = false;
    this.emit('change');
    return this;
  }

  setMode(mode: TransformMode): void { this.mode = mode; this.emit('change'); }
  setSpace(space: TransformSpace): void { this.space = space; this.emit('change'); }
  setSize(size: number): void { this.size = size; this.emit('change'); }
  setTranslationSnap(snap: number | null): void { this.translationSnap = snap; }
  setRotationSnap(snap: number | null): void { this.rotationSnap = snap; }

  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, set = new Set());
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  private emit(type: string, value?: unknown): void {
    const set = this.listeners.get(type);
    if (!set) return;
    const event: TransformControlsEvent = { type, value, target: this };
    for (const listener of [...set]) listener(event);
  }

  /** The handle's orientation: the object's when local (scale is always local), else world axes. */
  private handleQuaternion(): Quaternion | null {
    if (!this.object || (this.space !== 'local' && this.mode !== 'scale')) return null;
    this.object.updateWorldMatrix(true, false);
    _m.fromArray(this.object.matrixWorld.elements as number[]).decompose(_v, _q, _scaleTmp);
    return _q.clone();
  }

  private worldPosition(out: Vector3): Vector3 {
    const object = this.object!;
    object.updateWorldMatrix(true, false);
    const e = object.matrixWorld.elements;
    return out.set(e[12], e[13], e[14]);
  }

  /** The part of the handle under the pointer at element pixel (x, y), if any. */
  hitTest(x: number, y: number): string | null {
    const object = this.object;
    if (!object || !this.helper.visible) return null;
    const camera = this.camera;
    camera.updateMatrixWorld();
    const width = this.element.clientWidth || 1, height = this.element.clientHeight || 1;
    const ce = camera.matrixWorld.elements;
    const center = this.worldPosition(new Vector3());
    const depth = -((center.x - ce[12]) * ce[8] + (center.y - ce[13]) * ce[9] + (center.z - ce[14]) * ce[10])
      / (Math.hypot(ce[8], ce[9], ce[10]) || 1);
    const unit = KotOR.transformGizmoUnit(depth, camera.fov ?? 50, height, this.size);
    const right = { x: ce[0], y: ce[1], z: ce[2] }, up = { x: ce[4], y: ce[5], z: ce[6] };
    const nr = Math.hypot(right.x, right.y, right.z) || 1, nu = Math.hypot(up.x, up.y, up.z) || 1;
    right.x /= nr; right.y /= nr; right.z /= nr; up.x /= nu; up.y /= nu; up.z /= nu;
    const shapes = KotOR.transformGizmoPickShapes(this.mode, center, this.handleQuaternion(), unit, right, up, { x: this.showX, y: this.showY, z: this.showZ });

    const toScreen = (p: number[]): Vector2 | null => {
      _v.set(p[0], p[1], p[2]).applyMatrix4(camera.matrixWorldInverse as Matrix4);
      if (_v.z >= 0) return null;
      _v.applyMatrix4(camera.projectionMatrix as Matrix4);
      return new Vector2(((_v.x + 1) / 2) * width, ((1 - _v.y) / 2) * height);
    };
    for (const shape of shapes) {
      if (!shape.area) continue;
      const poly = shape.area.map(toScreen);
      if (poly.every((p): p is Vector2 => !!p) && insidePolygon(x, y, poly)) return shape.axis;
    }
    let best: string | null = null, bestDistance = GRAB_PIXELS;
    for (const shape of shapes) {
      const s = shape.segments;
      for (let i = 0; i + 1 < s.length; i += 2) {
        const a = toScreen(s[i]), b = toScreen(s[i + 1]);
        if (!a || !b) continue;
        const d = segmentDistance(x, y, a.x, a.y, b.x, b.y);
        if (d < bestDistance) { bestDistance = d; best = shape.axis; }
      }
    }
    return best;
  }

  private local(e: PointerEvent): { x: number; y: number; ndc: Vector2 } {
    const rect = this.element.getBoundingClientRect();
    const x = e.clientX - rect.left, y = e.clientY - rect.top;
    return { x, y, ndc: new Vector2((x / (rect.width || 1)) * 2 - 1, -(y / (rect.height || 1)) * 2 + 1) };
  }

  private ray(ndc: Vector2): Ray {
    const camera = this.camera;
    const ray = new Ray();
    ray.origin.setFromMatrixPosition(camera.matrixWorld as Matrix4);
    ray.direction.set(ndc.x, ndc.y, 0.5).applyMatrix4(camera.projectionMatrixInverse as Matrix4).applyMatrix4(camera.matrixWorld as Matrix4).sub(ray.origin).normalize();
    return ray;
  }

  /** Screen angle (y up) of element pixel (x, y) around the handle's projected centre. */
  private screenAngle(x: number, y: number): number {
    const camera = this.camera;
    const width = this.element.clientWidth || 1, height = this.element.clientHeight || 1;
    this.worldPosition(_v2).applyMatrix4(camera.matrixWorldInverse as Matrix4).applyMatrix4(camera.projectionMatrix as Matrix4);
    const cx = ((_v2.x + 1) / 2) * width, cy = ((1 - _v2.y) / 2) * height;
    return Math.atan2(-(y - cy), x - cx);
  }

  private axisVector(name: string, out: Vector3): Vector3 {
    const axes = KotOR.transformGizmoAxes(this.handleQuaternion());
    const i = name === 'X' ? 0 : name === 'Y' ? 1 : 2;
    return out.set(axes[i][0], axes[i][1], axes[i][2]);
  }

  private pointerDown(e: PointerEvent): void {
    if (!this.enabled || !this.object || this.dragging || e.button !== 0) return;
    const { x, y, ndc } = this.local(e);
    const axis = this.hitTest(x, y);
    if (axis !== this.axis) { this.axis = axis; this.emit('change'); }
    if (!axis) return;

    const object = this.object;
    object.updateWorldMatrix(true, false);
    _m.fromArray(object.matrixWorld.elements as number[]).decompose(this.startWorldPosition, this.startWorldQuaternion, _scaleTmp);
    this.startScale.set(object.scale.x, object.scale.y, object.scale.z);
    if (object.parent) {
      _m2.fromArray(object.parent.matrixWorld.elements as number[]);
      this.parentInverse.copy(_m2).invert();
      _m2.decompose(_v, this.parentQuaternionInverse, _scaleTmp);
      this.parentQuaternionInverse.invert();
    } else {
      this.parentInverse.identity();
      this.parentQuaternionInverse.identity();
    }

    if (this.mode === 'rotate') {
      this.startAngle = this.screenAngle(x, y);
      this.angle = 0;
    } else {
      const center = this.startWorldPosition;
      const ray = this.ray(ndc);
      const view = _v2.copy(ray.direction).negate();
      if (axis.length === 2) {
        // Plane drag: the plane holding both axes.
        const third = 'XYZ'.split('').find((c) => !axis.includes(c))!;
        this.dragPlane.setFromNormalAndCoplanarPoint(this.axisVector(third, _v), center);
      } else {
        // Axis drag: the plane holding the axis that faces the camera most.
        const d = this.axisVector(axis, this.dragAxis);
        const normal = new Vector3().crossVectors(d, new Vector3().crossVectors(view, d));
        if (normal.lengthSq() < 1e-8) normal.copy(view);
        this.dragPlane.setFromNormalAndCoplanarPoint(normal.normalize(), center);
      }
      if (!ray.intersectPlane(this.dragPlane, this.dragStart)) return;
    }

    this.pointerId = e.pointerId;
    try { this.element.setPointerCapture?.(e.pointerId); } catch { /* not an active pointer */ }
    this.dragging = true;
    this.emit('mouseDown');
    this.emit('dragging-changed', true);
  }

  private pointerMove(e: PointerEvent): void {
    if (!this.enabled || !this.object) return;
    const { x, y, ndc } = this.local(e);
    if (!this.dragging) {
      const axis = this.hitTest(x, y);
      if (axis !== this.axis) { this.axis = axis; this.emit('change'); }
      return;
    }
    if (e.pointerId !== this.pointerId || !this.axis) return;
    const object = this.object, axis = this.axis;

    if (this.mode === 'rotate') {
      // Unwrapped screen angle since the drag began.
      const a = this.screenAngle(x, y);
      let step = a - this.startAngle;
      step = Math.atan2(Math.sin(step), Math.cos(step));
      this.angle += step;
      this.startAngle = a;
      const camera = this.camera.matrixWorld.elements;
      const toCamera = new Vector3(camera[12], camera[13], camera[14]).sub(this.startWorldPosition).normalize();
      const rotationAxis = axis === 'E' ? toCamera.clone() : this.axisVector(axis, new Vector3());
      const sign = rotationAxis.dot(toCamera) >= 0 ? 1 : -1;
      let angle = sign * this.angle;
      if (this.rotationSnap) angle = Math.round(angle / this.rotationSnap) * this.rotationSnap;
      const world = new Quaternion().setFromAxisAngle(rotationAxis.normalize(), angle).multiply(this.startWorldQuaternion);
      const local = this.parentQuaternionInverse.clone().multiply(world);
      object.quaternion.set(local.x, local.y, local.z, local.w);
    } else {
      const hit = new Vector3();
      if (!this.ray(ndc).intersectPlane(this.dragPlane, hit)) return;
      if (this.mode === 'translate') {
        const delta = hit.clone().sub(this.dragStart);
        if (axis.length === 1) {
          const along = delta.dot(this.dragAxis);
          delta.copy(this.dragAxis).multiplyScalar(along);
        }
        const world = this.startWorldPosition.clone().add(delta);
        const snap = this.translationSnap;
        if (snap) {
          if (this.space === 'world') {
            if (axis.includes('X')) world.x = Math.round(world.x / snap) * snap;
            if (axis.includes('Y')) world.y = Math.round(world.y / snap) * snap;
            if (axis.includes('Z')) world.z = Math.round(world.z / snap) * snap;
          } else {
            world.copy(this.startWorldPosition);
            for (const name of axis) {
              const d = this.axisVector(name, new Vector3());
              world.addScaledVector(d, Math.round(delta.dot(d) / snap) * snap);
            }
          }
        }
        world.applyMatrix4(this.parentInverse);
        object.position.set(world.x, world.y, world.z);
      } else {
        const center = this.startWorldPosition;
        const s = this.startScale.clone();
        for (const name of axis) {
          const d = this.axisVector(name, new Vector3());
          const from = this.dragStart.clone().sub(center).dot(d);
          if (Math.abs(from) < 1e-6) continue;
          const factor = hit.clone().sub(center).dot(d) / from;
          if (name === 'X') s.x = this.startScale.x * factor;
          if (name === 'Y') s.y = this.startScale.y * factor;
          if (name === 'Z') s.z = this.startScale.z * factor;
        }
        object.scale.set(s.x, s.y, s.z);
      }
    }
    object.updateWorldMatrix(false, true);
    this.emit('objectChange');
    this.emit('change');
  }

  private pointerUp(e: PointerEvent): void {
    if (!this.dragging || e.pointerId !== this.pointerId) return;
    try { this.element.releasePointerCapture?.(e.pointerId); } catch { /* not an active pointer */ }
    this.endDrag();
  }

  private endDrag(): void {
    this.dragging = false;
    this.pointerId = -1;
    this.emit('mouseUp');
    this.emit('dragging-changed', false);
  }
}
