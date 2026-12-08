import { Quaternion, Vector3 } from "@math";

/** What a mouse button does while dragging (-1 / NONE: nothing, left for picking). */
export const OrbitAction = {
  NONE: -1,
  ROTATE: 0,
  DOLLY: 1,
  PAN: 2,
  /** Mouse-look from where the camera stands, moving with WASD/QE. Pans where flying is off. */
  FLY: 3,
} as const;
export type OrbitAction = typeof OrbitAction[keyof typeof OrbitAction];

interface Vec3Like { x: number; y: number; z: number }

/** The camera the controls move: perspective (fov) or orthographic (frustum and zoom). */
export interface OrbitCamera {
  position: Vec3Like & { set(x: number, y: number, z: number): unknown };
  up: Vec3Like;
  matrix: { elements: ArrayLike<number> };
  lookAt(x: number, y: number, z: number): void;
  updateMatrix(): void;
  isPerspectiveCamera?: boolean;
  isOrthographicCamera?: boolean;
  fov?: number;
  zoom?: number;
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  updateProjectionMatrix?(): void;
}

const EPS = 1e-6;

/** Pointer capture, tolerating pointers the browser does not track (synthetic events). */
function capture(element: HTMLElement, pointerId: number, on: boolean): void {
  try {
    if (on) element.setPointerCapture?.(pointerId);
    else element.releasePointerCapture?.(pointerId);
  } catch {
    // Not an active pointer: dragging still works while it stays over the element.
  }
}
const _offset = new Vector3();
const _v = new Vector3();
const _right = new Vector3();
const _q = new Quaternion();

/** Fly keys by physical key, so they sit under the left hand on any layout: [forward, right, up]. */
const FLY_KEYS: Record<string, [number, number, number]> = {
  KeyW: [1, 0, 0],
  KeyS: [-1, 0, 0],
  KeyD: [0, 1, 0],
  KeyA: [0, -1, 0],
  KeyE: [0, 0, 1],
  KeyQ: [0, 0, -1],
};
/** Fly speed limits (metres per second), the wheel's step, and Shift's boost. */
export const FLY_SPEED_MIN = 0.5;
export const FLY_SPEED_MAX = 200;
const FLY_SPEED_STEP = 1.25;
const FLY_BOOST = 3;
/** Pointer travel (px) after which a right-button press counts as a fly, not a click. */
const FLY_CLICK_SLOP = 5;
const _yUp = new Vector3(0, 1, 0);

/**
 * Editor camera orbiting a target: drag to rotate around it, pan across the
 * view or dolly towards it, wheel to zoom, with optional damping. Works in
 * the camera's own up axis (Z-up in Forge).
 */
export class EditorOrbitControls {
  readonly target = new Vector3();
  enabled = true;
  enableDamping = false;
  dampingFactor = 0.05;
  enableRotate = true;
  enableZoom = true;
  enablePan = true;
  rotateSpeed = 1;
  zoomSpeed = 1;
  panSpeed = 1;
  minDistance = 0;
  maxDistance = Infinity;
  /** The action for each mouse button. */
  readonly mouseButtons: { LEFT: OrbitAction; MIDDLE: OrbitAction; RIGHT: OrbitAction } = {
    LEFT: OrbitAction.ROTATE, MIDDLE: OrbitAction.DOLLY, RIGHT: OrbitAction.PAN,
  };
  /** Whether FLY buttons fly; when false they pan. Flying also needs rotation and a perspective camera. */
  enableFly = false;
  /** Fly speed in metres per second (Shift moves faster). The wheel changes it while flying. */
  flySpeed = 8;
  /** Mouse-look speed in radians per pixel. */
  lookSpeed = 0.004;
  /** Called when flying starts or stops, or the fly speed changes. */
  onFlyChange?: () => void;
  /**
   * Whether the last fly gesture moved the camera (by mouse or keys). A press
   * that did not is a click, which may open a menu.
   */
  flew = false;

  private readonly flyKeys = new Set<string>();
  private flyBoost = false;
  private flyTravel = 0;

  private theta = 0;
  private phi = 0;
  private scale = 1;
  private readonly pan = new Vector3();
  private action: OrbitAction = OrbitAction.NONE;
  private pointerId = -1;
  private lastX = 0;
  private lastY = 0;

  private readonly onPointerDown = (e: PointerEvent): void => this.pointerDown(e);
  private readonly onPointerMove = (e: PointerEvent): void => this.pointerMove(e);
  private readonly onPointerUp = (e: PointerEvent): void => this.pointerUp(e);
  private readonly onWheel = (e: WheelEvent): void => this.wheel(e);
  private readonly onContextMenu = (e: Event): void => { if (this.enabled) e.preventDefault(); };
  private readonly onFlyKeyDown = (e: KeyboardEvent): void => this.flyKeyDown(e);
  private readonly onFlyKeyUp = (e: KeyboardEvent): void => this.flyKeyUp(e);
  private readonly onFlyBlur = (): void => { this.flyKeys.clear(); this.flyBoost = false; };

  constructor(public camera: OrbitCamera, private readonly element: HTMLElement) {
    element.addEventListener('pointerdown', this.onPointerDown);
    element.addEventListener('pointercancel', this.onPointerUp);
    element.addEventListener('wheel', this.onWheel, { passive: false });
    element.addEventListener('contextmenu', this.onContextMenu);
    element.style.touchAction = 'none';
  }

  dispose(): void {
    this.stopFlyKeys();
    this.element.removeEventListener('pointerdown', this.onPointerDown);
    this.element.removeEventListener('pointercancel', this.onPointerUp);
    this.element.removeEventListener('pointermove', this.onPointerMove);
    this.element.removeEventListener('pointerup', this.onPointerUp);
    this.element.removeEventListener('wheel', this.onWheel);
    this.element.removeEventListener('contextmenu', this.onContextMenu);
  }

  /** Whether the camera is flying (a FLY button is held). */
  get flying(): boolean {
    return this.action === OrbitAction.FLY;
  }

  /** Apply pending rotation, zoom and pan, and any fly movement; true when the camera moved. */
  update(delta?: number): boolean {
    const flew = this.flyStep(delta ?? 0);
    const camera = this.camera, p = camera.position, t = this.target;
    // Orbit in a Y-up frame so the camera's up axis is the pole.
    const toYUp = new Quaternion().setFromUnitVectors(_v.set(camera.up.x, camera.up.y, camera.up.z).normalize(), _yUp);
    const fromYUp = toYUp.clone().invert();
    _offset.set(p.x - t.x, p.y - t.y, p.z - t.z).applyQuaternion(toYUp);

    let radius = _offset.length();
    let theta = Math.atan2(_offset.x, _offset.z);
    let phi = radius > 0 ? Math.acos(Math.min(1, Math.max(-1, _offset.y / radius))) : 0;
    const k = this.enableDamping ? this.dampingFactor : 1;
    theta += this.theta * k;
    phi = Math.min(Math.PI - EPS, Math.max(EPS, phi + this.phi * k));
    if (camera.isPerspectiveCamera !== false && !camera.isOrthographicCamera) {
      radius = Math.min(this.maxDistance, Math.max(this.minDistance, radius * this.scale));
    }
    t.x += this.pan.x * k; t.y += this.pan.y * k; t.z += this.pan.z * k;

    const sinPhi = Math.sin(phi);
    _offset.set(radius * sinPhi * Math.sin(theta), radius * Math.cos(phi), radius * sinPhi * Math.cos(theta)).applyQuaternion(fromYUp);
    const moved = flew || Math.abs(this.theta) + Math.abs(this.phi) > EPS || this.pan.lengthSq() > EPS * EPS || Math.abs(this.scale - 1) > EPS;
    p.set(t.x + _offset.x, t.y + _offset.y, t.z + _offset.z);
    camera.lookAt(t.x, t.y, t.z);

    if (this.enableDamping) {
      this.theta *= 1 - this.dampingFactor;
      this.phi *= 1 - this.dampingFactor;
      this.pan.multiplyScalar(1 - this.dampingFactor);
      if (Math.abs(this.theta) < EPS) this.theta = 0;
      if (Math.abs(this.phi) < EPS) this.phi = 0;
      if (this.pan.lengthSq() < EPS * EPS) this.pan.set(0, 0, 0);
    } else {
      this.theta = 0; this.phi = 0; this.pan.set(0, 0, 0);
    }
    this.scale = 1;
    return moved;
  }

  /** Rotate by a screen drag of (dx, dy) pixels. */
  rotateBy(dx: number, dy: number): void {
    const height = this.element.clientHeight || 1;
    this.theta -= (2 * Math.PI * dx / height) * this.rotateSpeed;
    this.phi -= (2 * Math.PI * dy / height) * this.rotateSpeed;
  }

  /** Pan so the scene follows a drag of (dx, dy) pixels. */
  panBy(dx: number, dy: number): void {
    const camera = this.camera, el = this.element;
    const width = el.clientWidth || 1, height = el.clientHeight || 1;
    camera.updateMatrix();
    const m = camera.matrix.elements;
    let unitsX: number, unitsY: number;
    if (camera.isOrthographicCamera) {
      const zoom = camera.zoom ?? 1;
      unitsX = dx * ((camera.right ?? 1) - (camera.left ?? -1)) / zoom / width;
      unitsY = dy * ((camera.top ?? 1) - (camera.bottom ?? -1)) / zoom / height;
    } else {
      const p = camera.position, t = this.target;
      const distance = Math.hypot(p.x - t.x, p.y - t.y, p.z - t.z) * Math.tan(((camera.fov ?? 50) / 2) * Math.PI / 180);
      unitsX = 2 * dx * distance / height;
      unitsY = 2 * dy * distance / height;
    }
    unitsX *= this.panSpeed; unitsY *= this.panSpeed;
    // Camera right (column 0) and up (column 1) in world space.
    this.pan.x += -m[0] * unitsX + m[4] * unitsY;
    this.pan.y += -m[1] * unitsX + m[5] * unitsY;
    this.pan.z += -m[2] * unitsX + m[6] * unitsY;
  }

  /**
   * Turn the view by a drag of (dx, dy) pixels, keeping the camera where it is:
   * the target swings around it at the same distance.
   */
  lookBy(dx: number, dy: number): void {
    const camera = this.camera, p = camera.position, t = this.target;
    const up = _v.set(camera.up.x, camera.up.y, camera.up.z).normalize();
    const offset = _offset.set(t.x - p.x, t.y - p.y, t.z - p.z);
    if (offset.lengthSq() < EPS) return;
    offset.applyQuaternion(_q.setFromAxisAngle(up, -dx * this.lookSpeed));
    _right.crossVectors(offset, up);
    if (_right.lengthSq() > EPS) {
      const pitched = offset.clone().applyQuaternion(_q.setFromAxisAngle(_right.normalize(), -dy * this.lookSpeed));
      // Stop short of looking straight up or down, where yaw has no axis.
      if (Math.abs(pitched.clone().normalize().dot(up)) < 0.995) offset.copy(pitched);
    }
    t.x = p.x + offset.x; t.y = p.y + offset.y; t.z = p.z + offset.z;
  }

  /** Multiply the fly speed (the wheel while flying), within its limits. */
  scaleFlySpeed(factor: number): void {
    const next = Math.min(FLY_SPEED_MAX, Math.max(FLY_SPEED_MIN, this.flySpeed * factor));
    if (next === this.flySpeed) return;
    this.flySpeed = next;
    this.onFlyChange?.();
  }

  /** The speed the camera flies at now, with Shift's boost. */
  currentFlySpeed(): number {
    return this.flySpeed * (this.flyBoost ? FLY_BOOST : 1);
  }

  /** Move the camera and target together for the held fly keys; true when it moved. */
  private flyStep(delta: number): boolean {
    if (!this.flying || !this.flyKeys.size || !(delta > 0)) return false;
    let forward = 0, right = 0, up = 0;
    for (const code of this.flyKeys) {
      const [f, r, u] = FLY_KEYS[code];
      forward += f; right += r; up += u;
    }
    if (!forward && !right && !up) return false;
    const camera = this.camera, p = camera.position, t = this.target;
    const upAxis = new Vector3(camera.up.x, camera.up.y, camera.up.z).normalize();
    const look = new Vector3(t.x - p.x, t.y - p.y, t.z - p.z).normalize();
    const side = new Vector3().crossVectors(look, upAxis).normalize();
    const move = look.multiplyScalar(forward).addScaledVector(side, right).addScaledVector(upAxis, up);
    if (move.lengthSq() < EPS) return false;
    // A long frame (a hitch, a background tab) must not throw the camera across the module.
    move.normalize().multiplyScalar(this.currentFlySpeed() * Math.min(delta, 0.1));
    p.set(p.x + move.x, p.y + move.y, p.z + move.z);
    t.x += move.x; t.y += move.y; t.z += move.z;
    return true;
  }

  private canFly(): boolean {
    const camera = this.camera;
    return this.enableFly && this.enableRotate && !camera.isOrthographicCamera && camera.isPerspectiveCamera !== false;
  }

  private flyKeyDown(e: KeyboardEvent): void {
    if (e.key === 'Shift') this.flyBoost = true;
    if (!FLY_KEYS[e.code] || e.ctrlKey || e.metaKey || e.altKey) return;
    // Held fly keys belong to the camera, not the editor's tool shortcuts.
    e.preventDefault();
    e.stopPropagation();
    this.flyBoost = e.shiftKey;
    this.flyKeys.add(e.code);
    this.flew = true;
  }

  private flyKeyUp(e: KeyboardEvent): void {
    if (e.key === 'Shift') this.flyBoost = false;
    if (!FLY_KEYS[e.code]) return;
    e.preventDefault();
    e.stopPropagation();
    this.flyKeys.delete(e.code);
  }

  private startFlyKeys(): void {
    // Capture on the window runs before the editor's own key handlers.
    window.addEventListener('keydown', this.onFlyKeyDown, true);
    window.addEventListener('keyup', this.onFlyKeyUp, true);
    window.addEventListener('blur', this.onFlyBlur);
  }

  private stopFlyKeys(): void {
    if (typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.onFlyKeyDown, true);
    window.removeEventListener('keyup', this.onFlyKeyUp, true);
    window.removeEventListener('blur', this.onFlyBlur);
    this.flyKeys.clear();
    this.flyBoost = false;
  }

  /** Zoom in (factor < 1) or out (> 1). */
  dollyBy(factor: number): void {
    const camera = this.camera;
    if (camera.isOrthographicCamera) {
      camera.zoom = Math.max(EPS, (camera.zoom ?? 1) / factor);
      camera.updateProjectionMatrix?.();
    } else {
      this.scale *= factor;
    }
  }

  private zoomFactor(): number {
    return Math.pow(0.95, this.zoomSpeed);
  }

  private pointerDown(e: PointerEvent): void {
    if (!this.enabled || this.pointerId !== -1) return;
    let action = e.button === 0 ? this.mouseButtons.LEFT : e.button === 1 ? this.mouseButtons.MIDDLE : e.button === 2 ? this.mouseButtons.RIGHT : OrbitAction.NONE;
    // Modifier + rotate pans, as in most editors.
    if (action === OrbitAction.ROTATE && (e.ctrlKey || e.metaKey || e.shiftKey)) action = OrbitAction.PAN;
    if (action === OrbitAction.FLY && !this.canFly()) action = OrbitAction.PAN;
    if (action === OrbitAction.ROTATE && !this.enableRotate) return;
    if (action === OrbitAction.PAN && !this.enablePan) return;
    if (action === OrbitAction.DOLLY && !this.enableZoom) return;
    if (action === OrbitAction.NONE) return;
    this.action = action;
    this.pointerId = e.pointerId;
    this.lastX = e.clientX; this.lastY = e.clientY;
    if (action === OrbitAction.FLY) {
      this.flew = false;
      this.flyTravel = 0;
      this.flyBoost = e.shiftKey;
      this.startFlyKeys();
      this.onFlyChange?.();
    }
    capture(this.element, e.pointerId, true);
    this.element.addEventListener('pointermove', this.onPointerMove);
    this.element.addEventListener('pointerup', this.onPointerUp);
  }

  private pointerMove(e: PointerEvent): void {
    if (e.pointerId !== this.pointerId) return;
    const dx = e.clientX - this.lastX, dy = e.clientY - this.lastY;
    this.lastX = e.clientX; this.lastY = e.clientY;
    if (!this.enabled) return;
    if (this.action === OrbitAction.FLY) {
      this.flyBoost = e.shiftKey;
      this.flyTravel += Math.abs(dx) + Math.abs(dy);
      if (this.flyTravel > FLY_CLICK_SLOP) this.flew = true;
      this.lookBy(dx, dy);
    }
    else if (this.action === OrbitAction.ROTATE) this.rotateBy(dx, dy);
    else if (this.action === OrbitAction.PAN) this.panBy(dx, dy);
    else if (this.action === OrbitAction.DOLLY && dy !== 0) this.dollyBy(dy > 0 ? 1 / this.zoomFactor() : this.zoomFactor());
  }

  private pointerUp(e: PointerEvent): void {
    if (e.pointerId !== this.pointerId) return;
    capture(this.element, e.pointerId, false);
    this.element.removeEventListener('pointermove', this.onPointerMove);
    this.element.removeEventListener('pointerup', this.onPointerUp);
    this.pointerId = -1;
    const wasFlying = this.action === OrbitAction.FLY;
    this.action = OrbitAction.NONE;
    if (wasFlying) {
      this.stopFlyKeys();
      this.onFlyChange?.();
    }
  }

  private wheel(e: WheelEvent): void {
    if (this.flying) {
      // While flying the wheel sets the speed, as in other editors.
      e.preventDefault();
      if (e.deltaY < 0) this.scaleFlySpeed(FLY_SPEED_STEP);
      else if (e.deltaY > 0) this.scaleFlySpeed(1 / FLY_SPEED_STEP);
      return;
    }
    if (!this.enabled || !this.enableZoom || this.action !== OrbitAction.NONE) return;
    e.preventDefault();
    if (e.deltaY < 0) this.dollyBy(this.zoomFactor());
    else if (e.deltaY > 0) this.dollyBy(1 / this.zoomFactor());
  }
}
