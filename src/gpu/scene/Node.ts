import { Euler, Layers, Matrix3, Matrix4, Quaternion, Vector3, MathUtils } from '@math';
import { NodeVector } from './NodeVector';

const _m1 = new Matrix4();
const _q1 = new Quaternion();
const _v1 = new Vector3();
const _target = new Vector3();
const _position = new Vector3();
const _scale = new Vector3();
const _quaternion = new Quaternion();
const _xAxis = new Vector3(1, 0, 0);
const _yAxis = new Vector3(0, 1, 0);
const _zAxis = new Vector3(0, 0, 1);

export interface NodeEvent { type: string; target?: Node; child?: Node; [key: string]: unknown }
type Listener = (event: NodeEvent) => void;

let _nodeId = 0;

/** The nodes of an unchanged subtree a walk replays: the same object until it is walked again. */
export interface WalkRun {
  readonly nodes: Node[];
  /** What whoever takes whole runs made of these nodes (kept by SceneCollector). */
  collected: object | null;
}

/**
 * Scene graph node for the WebGPU renderer. Field names and matrix semantics
 * match three's Object3D (r186), including the manual dirty-flag flow
 * (`matrixAutoUpdate`, `matrixWorldNeedsUpdate`, `updateWorldMatrix(parents,
 * children, force)`), so engine classes can move from Object3D to Node by
 * changing their base class.
 */
export class Node {
  static DEFAULT_UP = new Vector3(0, 1, 0);
  static DEFAULT_MATRIX_AUTO_UPDATE = true;
  static DEFAULT_MATRIX_WORLD_AUTO_UPDATE = true;

  readonly isObject3D = true;
  readonly isNode = true;
  readonly id = _nodeId++;
  uuid = MathUtils.generateUUID();
  name = '';
  type = 'Node';
  parent: Node | null = null;
  children: Node[] = [];
  up = Node.DEFAULT_UP.clone();

  /**
   * Set when position, quaternion or scale is written ({@link touchTransform});
   * the matrix is checked against them, and this cleared, at the next
   * automatic update.
   */
  transformTouched = true;
  readonly position: NodeVector = new NodeVector(this, 0, 0, 0);
  readonly rotation = new Euler();
  readonly quaternion = new Quaternion();
  readonly scale: NodeVector = new NodeVector(this, 1, 1, 1);
  readonly normalMatrix = new Matrix3();

  matrix = new Matrix4();
  matrixWorld = new Matrix4();
  private _matrixAutoUpdate = Node.DEFAULT_MATRIX_AUTO_UPDATE;
  matrixWorldAutoUpdate = Node.DEFAULT_MATRIX_WORLD_AUTO_UPDATE;
  private _matrixWorldNeedsUpdate = false;
  /** Optional pivot (three r186): rotation/scale happen about this local point. */
  pivot: Vector3 | null = null;
  /**
   * Bumped whenever matrixWorld is recomputed. Children compare it with the
   * value they last composed against, so a parent refreshed out of band
   * (updateWorldMatrix(true, false)) still carries them along.
   */
  worldVersion = 0;
  private _parentWorldVersion = -1;
  private _parentWorldOf: Node | null = null;
  /** The world matrix last seen on a node that has it written by hand. */
  private _handWorld: number[] | null = null;
  /**
   * The position, quaternion and scale the local matrix was last composed
   * from (NaN until the first compose). One array of doubles: every touched
   * node is compared with it, and ten number fields are ten heap reads.
   */
  private readonly _composed = [NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN, NaN];

  layers = new Layers();
  private _visible = true;
  /**
   * The {@link Node.changeEpoch} this node or something under it last changed
   * in (shown or hidden, children added or removed, matrix recomposed or
   * flagged): what a cached walk of a subtree checks before replaying.
   */
  private _changedIn = -1;
  private _visitCache: (WalkRun & { epoch: number }) | null = null;
  /** The epoch updateVisibleMatrixWorldAndVisitCached last walked this node in. */
  private _visitedIn = -1;
  /** Bumped when this node or anything under it is shown, hidden, added or removed. */
  private _shapeVersion = 0;
  /** Every node of this subtree, parents first, as of a shape version (null: it can't be walked flat). */
  private _flat: { shape: number; nodes: Node[] | null } | null = null;
  /** This subtree's visible nodes a caller keeps, as of a shape version. */
  private _kept: (WalkRun & { shape: number; keep: (node: Node) => boolean }) | null = null;
  /** Epoch of {@link settleMatrixWorld}: world matrices are current unless something changed in it or later. */
  private _settledIn = -1;
  /**
   * This node's own {@link worldVersion} when {@link settleMatrixWorld}, or a
   * walk since, last brought the nodes under it up to date. A reader of one
   * bone's world matrix refreshes this node on the way there and leaves the
   * other bones behind: only the version tells.
   */
  private _settledVersion = -1;
  private _walkedVersion = -1;
  /** The pose batch that last moved it (animation managers' mark; here so writing it never reshapes a node). */
  touchedInBatch = 0;
  /** Advanced once a frame by whoever caches walks (the renderer). */
  static changeEpoch = 0;
  castShadow = false;
  receiveShadow = false;
  frustumCulled = true;
  renderOrder = 0;
  /**
   * What this node draws is in world space already (an emitter's particles),
   * so nothing reads its world matrix frame by frame: the walks made every
   * frame leave it behind when its parent moves. updateMatrixWorld and
   * updateWorldMatrix still bring it up to date for whoever wants to read it.
   */
  placesItself = false;
  private _static = false;
  /** In a run of nodes a collector sorted once (set by SceneCollector): what it was sorted by is counted below. */
  collected = false;
  /** Bumped when a collected mesh changes in a way that sorts it differently. */
  static collectChanges = 0;
  userData: Record<string, any> = {};

  private _listeners: Map<string, Listener[]> | undefined;

  constructor() {
    const rotation = this.rotation;
    const quaternion = this.quaternion;
    rotation._onChange(() => { quaternion.setFromEuler(rotation, false); this.touchTransform(); });
    // The Euler angles follow the quaternion when read: posing writes every
    // bone's quaternion, and next to nothing reads the angles back.
    rotation._onResolve(() => { rotation.setFromQuaternion(quaternion, undefined, false); });
    quaternion._onChange(() => { rotation._stale = true; this.touchTransform(); });
  }

  // --- events (three EventDispatcher compatible) -------------------------

  addEventListener(type: string, listener: Listener): void {
    const map = this._listeners ??= new Map();
    const list = map.get(type);
    if (!list) map.set(type, [listener]);
    else if (!list.includes(listener)) list.push(listener);
  }

  hasEventListener(type: string, listener: Listener): boolean {
    return this._listeners?.get(type)?.includes(listener) ?? false;
  }

  removeEventListener(type: string, listener: Listener): void {
    const list = this._listeners?.get(type);
    if (!list) return;
    const i = list.indexOf(listener);
    if (i !== -1) list.splice(i, 1);
  }

  dispatchEvent(event: NodeEvent): void {
    const list = this._listeners?.get(event.type);
    if (!list) return;
    event.target = this;
    for (const listener of list.slice()) listener.call(this, event);
    event.target = undefined;
  }

  // --- transform helpers ---------------------------------------------------

  applyMatrix4(matrix: Matrix4): void {
    if (this.matrixAutoUpdate) this.updateMatrix();
    this.matrix.premultiply(matrix);
    this.matrix.decompose(this.position, this.quaternion, this.scale);
  }

  applyQuaternion(q: Quaternion): this { this.quaternion.premultiply(q); return this; }
  setRotationFromAxisAngle(axis: Vector3, angle: number): void { this.quaternion.setFromAxisAngle(axis, angle); }
  setRotationFromEuler(euler: Euler): void { this.quaternion.setFromEuler(euler, true); }
  setRotationFromMatrix(m: Matrix4): void { this.quaternion.setFromRotationMatrix(m); }
  setRotationFromQuaternion(q: Quaternion): void { this.quaternion.copy(q); }

  rotateOnAxis(axis: Vector3, angle: number): this { _q1.setFromAxisAngle(axis, angle); this.quaternion.multiply(_q1); return this; }
  rotateOnWorldAxis(axis: Vector3, angle: number): this { _q1.setFromAxisAngle(axis, angle); this.quaternion.premultiply(_q1); return this; }
  rotateX(angle: number): this { return this.rotateOnAxis(_xAxis, angle); }
  rotateY(angle: number): this { return this.rotateOnAxis(_yAxis, angle); }
  rotateZ(angle: number): this { return this.rotateOnAxis(_zAxis, angle); }

  translateOnAxis(axis: Vector3, distance: number): this {
    _v1.copy(axis).applyQuaternion(this.quaternion);
    this.position.add(_v1.multiplyScalar(distance));
    return this;
  }
  translateX(distance: number): this { return this.translateOnAxis(_xAxis, distance); }
  translateY(distance: number): this { return this.translateOnAxis(_yAxis, distance); }
  translateZ(distance: number): this { return this.translateOnAxis(_zAxis, distance); }

  localToWorld(vector: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    return vector.applyMatrix4(this.matrixWorld);
  }

  worldToLocal(vector: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    return vector.applyMatrix4(_m1.copy(this.matrixWorld).invert());
  }

  /** Rotate so +Z faces the target (cameras/lights face it with -Z). */
  lookAt(x: Vector3 | number, y?: number, z?: number): void {
    if (typeof x === 'number') _target.set(x, y!, z!);
    else _target.copy(x);
    const parent = this.parent;
    this.updateWorldMatrix(true, false);
    _position.setFromMatrixPosition(this.matrixWorld);
    if ((this as { isCamera?: boolean }).isCamera || (this as { isLight?: boolean }).isLight) _m1.lookAt(_position, _target, this.up);
    else _m1.lookAt(_target, _position, this.up);
    this.quaternion.setFromRotationMatrix(_m1);
    if (parent) {
      _m1.extractRotation(parent.matrixWorld);
      _q1.setFromRotationMatrix(_m1);
      this.quaternion.premultiply(_q1.invert());
    }
  }

  get visible(): boolean { return this._visible; }
  set visible(value: boolean) {
    if (value === this._visible) return;
    this._visible = value;
    this.markChanged();
    this.markShapeChanged();
  }

  /** Static nodes may be recorded into render bundles; mark them dirty when they change. */
  get static(): boolean { return this._static; }
  set static(value: boolean) {
    if (value === this._static) return;
    this._static = value;
    if (this.collected) Node.collectChanges++;
  }

  /** Whether updates keep the local matrix to position, quaternion and scale. Turned on, it catches up with them. */
  get matrixAutoUpdate(): boolean { return this._matrixAutoUpdate; }
  set matrixAutoUpdate(value: boolean) {
    if (value && !this._matrixAutoUpdate) this.markChanged();
    this._matrixAutoUpdate = value;
  }

  /** Position, quaternion or scale was written: whatever kept this subtree as it was looks again. */
  touchTransform(): void {
    if (this.transformTouched) return;
    this.transformTouched = true;
    this.markChanged();
  }

  /** True when the world matrix must be recomposed; setting it also marks the node changed. */
  get matrixWorldNeedsUpdate(): boolean { return this._matrixWorldNeedsUpdate; }
  set matrixWorldNeedsUpdate(value: boolean) {
    this._matrixWorldNeedsUpdate = value;
    if (value) this.markChanged();
  }

  /**
   * Stamp this node and its ancestors with this frame's change epoch, so a
   * cached walk above it walks again. Stops at an ancestor stamped this
   * epoch already: its own ancestors were stamped with it.
   */
  markChanged(): void {
    const epoch = Node.changeEpoch;
    for (let node: Node | null = this; node != null && node._changedIn !== epoch; node = node.parent) node._changedIn = epoch;
  }

  private markShapeChanged(): void {
    for (let node: Node | null = this; node !== null && node !== undefined; node = node.parent) node._shapeVersion++;
  }

  // --- hierarchy -------------------------------------------------------------

  add(...objects: Node[]): this {
    for (const object of objects) {
      if (object === this) { console.error('Node.add: object can\'t be added as a child of itself.', object); continue; }
      if (!object?.isObject3D) { console.error('Node.add: object is not a Node.', object); continue; }
      object.removeFromParent();
      object.parent = this;
      this.children.push(object);
      this.markChanged();
      this.markShapeChanged();
      object.dispatchEvent({ type: 'added' });
      this.dispatchEvent({ type: 'childadded', child: object });
    }
    return this;
  }

  remove(...objects: Node[]): this {
    for (const object of objects) {
      const index = this.children.indexOf(object);
      if (index === -1) continue;
      object.parent = null;
      this.children.splice(index, 1);
      this.markChanged();
      this.markShapeChanged();
      object.dispatchEvent({ type: 'removed' });
      this.dispatchEvent({ type: 'childremoved', child: object });
    }
    return this;
  }

  removeFromParent(): this {
    this.parent?.remove(this);
    return this;
  }

  clear(): this {
    return this.remove(...this.children);
  }

  /** Re-parent while keeping the world transform. */
  attach(object: Node): this {
    this.updateWorldMatrix(true, false);
    _m1.copy(this.matrixWorld).invert();
    if (object.parent !== null) {
      object.parent.updateWorldMatrix(true, false);
      _m1.multiply(object.parent.matrixWorld);
    }
    object.applyMatrix4(_m1);
    object.removeFromParent();
    object.parent = this;
    this.children.push(object);
    this.markChanged();
    this.markShapeChanged();
    object.updateWorldMatrix(false, true);
    object.dispatchEvent({ type: 'added' });
    this.dispatchEvent({ type: 'childadded', child: object });
    return this;
  }

  getObjectById(id: number): Node | undefined { return this.getObjectByProperty('id', id); }
  getObjectByName(name: string): Node | undefined { return this.getObjectByProperty('name', name); }

  getObjectByProperty(name: string, value: unknown): Node | undefined {
    if ((this as Record<string, unknown>)[name] === value) return this;
    for (const child of this.children) {
      const object = child.getObjectByProperty(name, value);
      if (object !== undefined) return object;
    }
    return undefined;
  }

  getObjectsByProperty(name: string, value: unknown, result: Node[] = []): Node[] {
    if ((this as Record<string, unknown>)[name] === value) result.push(this);
    for (const child of this.children) child.getObjectsByProperty(name, value, result);
    return result;
  }

  getWorldPosition(target: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    return target.setFromMatrixPosition(this.matrixWorld);
  }

  getWorldQuaternion(target: Quaternion): Quaternion {
    this.updateWorldMatrix(true, false);
    this.matrixWorld.decompose(_position, target, _scale);
    return target;
  }

  getWorldScale(target: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    this.matrixWorld.decompose(_position, _quaternion, target);
    return target;
  }

  getWorldDirection(target: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    const e = this.matrixWorld.elements;
    return target.set(e[8], e[9], e[10]).normalize();
  }

  traverse(callback: (node: Node) => void): void {
    callback(this);
    const children = this.children;
    for (let i = 0, l = children.length; i < l; i++) children[i].traverse(callback);
  }

  traverseVisible(callback: (node: Node) => void): void {
    if (this.visible === false) return;
    callback(this);
    const children = this.children;
    for (let i = 0, l = children.length; i < l; i++) children[i].traverseVisible(callback);
  }

  traverseAncestors(callback: (node: Node) => void): void {
    const parent = this.parent;
    if (parent !== null) {
      callback(parent);
      parent.traverseAncestors(callback);
    }
  }

  // --- matrices (three r186 semantics) -------------------------------------

  updateMatrix(): void {
    const p = this.position, q = this.quaternion, sc = this.scale;
    const tx = p._x, ty = p._y, tz = p._z, x = q._x, y = q._y, z = q._z, w = q._w, sx = sc._x, sy = sc._y, sz = sc._z;
    // Matrix4.compose, on the fields.
    const m = this.matrix.elements;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    m[0] = (1 - (yy + zz)) * sx; m[1] = (xy + wz) * sx; m[2] = (xz - wy) * sx; m[3] = 0;
    m[4] = (xy - wz) * sy; m[5] = (1 - (xx + zz)) * sy; m[6] = (yz + wx) * sy; m[7] = 0;
    m[8] = (xz + wy) * sz; m[9] = (yz - wx) * sz; m[10] = (1 - (xx + yy)) * sz; m[11] = 0;
    m[12] = tx; m[13] = ty; m[14] = tz; m[15] = 1;
    const pivot = this.pivot;
    if (pivot !== null) {
      const px = pivot.x, py = pivot.y, pz = pivot.z;
      m[12] += px - m[0] * px - m[4] * py - m[8] * pz;
      m[13] += py - m[1] * px - m[5] * py - m[9] * pz;
      m[14] += pz - m[2] * px - m[6] * py - m[10] * pz;
    }
    const c = this._composed;
    c[0] = tx; c[1] = ty; c[2] = tz;
    c[3] = x; c[4] = y; c[5] = z; c[6] = w;
    c[7] = sx; c[8] = sy; c[9] = sz;
    this.transformTouched = false;
    this.matrixWorldNeedsUpdate = true;
  }

  /**
   * matrixAutoUpdate's compose, skipped when position, quaternion and scale
   * are unchanged since the last one: the local matrix is already theirs.
   * Unchanged nodes then skip their world multiply too, so a mostly static
   * graph costs a walk rather than a recompose per node per frame. Only a
   * touched node is compared: posing rewrites bones that then hold still.
   */
  private autoUpdateMatrix(): void {
    if (this.transformTouched || this.pivot !== null) this.recomposeIfMoved();
  }

  private recomposeIfMoved(): void {
    this.transformTouched = false;
    const p = this.position, q = this.quaternion, sc = this.scale, c = this._composed;
    if (this.pivot !== null
      || p._x !== c[0] || p._y !== c[1] || p._z !== c[2]
      || q._x !== c[3] || q._y !== c[4] || q._z !== c[5] || q._w !== c[6]
      || sc._x !== c[7] || sc._y !== c[8] || sc._z !== c[9]) this.updateMatrix();
  }

  /**
   * True when updateMatrix, and a world update after it, would change nothing:
   * the local matrix is already that of position, quaternion and scale, and
   * the world matrix was composed from it and the parent's as they are. (A
   * `matrix` written by hand is not noticed.)
   */
  isTransformCurrent(): boolean {
    if (this.pivot !== null) return false;
    const c = this._composed;
    if (this.transformTouched) {
      const p = this.position, q = this.quaternion, sc = this.scale;
      if (p._x !== c[0] || p._y !== c[1] || p._z !== c[2]
        || q._x !== c[3] || q._y !== c[4] || q._z !== c[5] || q._w !== c[6]
        || sc._x !== c[7] || sc._y !== c[8] || sc._z !== c[9]) return false;
      this.transformTouched = false;
    }
    return !this.worldStale(false);
  }

  /** Whether matrixWorld is stale: flagged, forced, or its parent moved since it was composed. */
  private worldStale(force: boolean | undefined): boolean {
    if (this._matrixWorldNeedsUpdate || force) return true;
    const parent = this.parent;
    if (parent !== this._parentWorldOf) return true;
    if (parent === null) return false;
    return parent.followedWorldVersion() !== this._parentWorldVersion;
  }

  /**
   * The version the nodes under this one follow. A world matrix written by
   * hand (matrixWorldAutoUpdate off) says nothing when it changes, so it is
   * compared with what it was: such a node is most often a scene root nobody
   * moves, and without this everything under it was recomposed at each update.
   */
  private followedWorldVersion(): number {
    if (this.matrixWorldAutoUpdate === true) return this.worldVersion;
    const now = this.matrixWorld.elements, seen = this._handWorld;
    if (seen === null) {
      this._handWorld = Array.from(now);
      return ++this.worldVersion;
    }
    for (let i = 0; i < 16; i++) {
      if (now[i] === seen[i]) continue;
      for (let j = i; j < 16; j++) seen[j] = now[j];
      return ++this.worldVersion;
    }
    return this.worldVersion;
  }

  /** {@link worldStale} for a walk made every frame. */
  private walkStale(force: boolean | undefined): boolean {
    return this.worldStale(force) && this.placesItself !== true;
  }

  private composeWorld(): void {
    if (this.matrixWorldAutoUpdate === true) {
      const parent = this.parent;
      if (parent === null) this.matrixWorld.copy(this.matrix);
      else this.matrixWorld.multiplyTransforms(parent.matrixWorld, this.matrix);
      this.worldVersion++;
    }
    this._parentWorldOf = this.parent;
    this._parentWorldVersion = this.parent ? this.parent.followedWorldVersion() : -1;
    this._matrixWorldNeedsUpdate = false;
  }

  updateMatrixWorld(force?: boolean): void {
    if (this._matrixAutoUpdate) this.autoUpdateMatrix();
    if (this.worldStale(force)) {
      this.composeWorld();
      force = true;
    }
    const children = this.children;
    for (let i = 0, l = children.length; i < l; i++) children[i].updateMatrixWorld(force);
  }

  /**
   * updateMatrixWorld for a subtree walked every frame (a posed model),
   * looping over a kept list of its nodes instead of recursing. Afterwards
   * {@link updateVisibleMatrixWorldAndVisitSettled} knows the matrices are
   * current until a node under here changes, and so does the next call: a
   * model nothing touched or moved costs these few checks, not its bones.
   */
  settleMatrixWorld(): void {
    let flat = this._flat;
    if (flat !== null && flat.nodes !== null && this._settledIn >= 0 && this._changedIn < this._settledIn && !this.isWorldStale()) return;
    if (flat === null || flat.shape !== this._shapeVersion) {
      const nodes: Node[] = [];
      let plain = true;
      this.traverse((node) => {
        if (node.placesItself !== true) nodes.push(node);
        if (node.updateMatrixWorld !== Node.prototype.updateMatrixWorld) plain = false;
      });
      flat = this._flat = { shape: this._shapeVersion, nodes: plain ? nodes : null };
    }
    const nodes = flat.nodes;
    if (nodes === null) this.updateMatrixWorld();
    else {
      // Parents come first, and a recomposed parent's version tells its children.
      for (let i = 0, l = nodes.length; i < l; i++) {
        const node = nodes[i];
        if (node._matrixAutoUpdate) node.autoUpdateMatrix();
        if (node.worldStale(false)) node.composeWorld();
      }
    }
    this._settledIn = ++Node.changeEpoch;
    this._settledVersion = this._walkedVersion = this.worldVersion;
  }

  /**
   * Whether an update now would recompose the world matrix (this node's own;
   * ancestors are taken as current), or one already has since the nodes under
   * it were settled.
   */
  isWorldStale(): boolean {
    if (this._matrixAutoUpdate) this.autoUpdateMatrix();
    return this.worldStale(false) || (this._settledIn >= 0 && this.worldVersion !== this._settledVersion);
  }

  /**
   * updateVisibleMatrixWorldAndVisit that passes `visit` only the nodes
   * `keep` keeps, and doesn't walk a subtree {@link settleMatrixWorld} made
   * current when nothing in it changed since: its kept nodes are replayed,
   * all at once through `visitRun` when given.
   */
  updateVisibleMatrixWorldAndVisitSettled(visit: (node: Node) => void, keep: (node: Node) => boolean, force?: boolean, visitRun?: (run: WalkRun) => void): void {
    if (this._visible === false) return;
    if (this._matrixAutoUpdate) this.autoUpdateMatrix();
    if (this.walkStale(force)) {
      this.composeWorld();
      force = true;
    }
    const settled = this._settledIn >= 0 && this._changedIn < this._settledIn;
    if (settled && force !== true && this.worldVersion === this._walkedVersion) {
      let kept = this._kept;
      if (kept === null || kept.shape !== this._shapeVersion || kept.keep !== keep) {
        const nodes: Node[] = [];
        this.traverseVisible((node) => { if (keep(node)) nodes.push(node); });
        kept = this._kept = { shape: this._shapeVersion, keep, nodes, collected: null };
      }
      if (visitRun !== undefined) { visitRun(kept); return; }
      const nodes = kept.nodes;
      for (let i = 0, l = nodes.length; i < l; i++) visit(nodes[i]);
      return;
    }
    if (keep(this)) visit(this);
    const children = this.children;
    for (let i = 0, l = children.length; i < l; i++) children[i].updateVisibleMatrixWorldAndVisitSettled(visit, keep, force, visitRun);
    // Moved as a whole: the visible nodes have caught up, and replay next time.
    if (settled) this._walkedVersion = this.worldVersion;
  }

  /**
   * updateMatrixWorld over visible subtrees only. A hidden subtree keeps its
   * pending flags and parent versions, so it catches up when shown; nothing
   * may read its world matrices meanwhile without updating them itself.
   */
  updateVisibleMatrixWorld(force?: boolean): void {
    if (this.visible === false) return;
    if (this._matrixAutoUpdate) this.autoUpdateMatrix();
    if (this.walkStale(force)) {
      this.composeWorld();
      force = true;
    }
    const children = this.children;
    for (let i = 0, l = children.length; i < l; i++) children[i].updateVisibleMatrixWorld(force);
  }

  /**
   * updateVisibleMatrixWorld that also passes each visible node to `visit`
   * once its world matrix is current, in traverseVisible order: one walk of
   * the graph where a renderer would otherwise make two each frame.
   */
  updateVisibleMatrixWorldAndVisit(visit: (node: Node) => void, force?: boolean): void {
    if (this.visible === false) return;
    if (this._matrixAutoUpdate) this.autoUpdateMatrix();
    if (this.walkStale(force)) {
      this.composeWorld();
      force = true;
    }
    visit(this);
    const children = this.children;
    for (let i = 0, l = children.length; i < l; i++) children[i].updateVisibleMatrixWorldAndVisit(visit, force);
  }

  /**
   * updateVisibleMatrixWorldAndVisit for a subtree that seldom changes (a
   * room): while nothing in it changed and its parent has not moved, its
   * last walk is replayed instead, passing `visit` only the nodes `replay`
   * kept. Where something did change, the same is asked of each child, so
   * one part turning in a room walks the way down to it and replays the rest;
   * a node is only cached once it held still since its last walk. `replay`
   * says per visited node whether a replay passes it again (true), may skip
   * it (false), or must walk to visit it (null: the subtree is not cached). A write to a node's position, quaternion or scale, or its
   * updateMatrix or matrixWorldNeedsUpdate, walks it again; one to `matrix` or
   * `pivot` by hand needs matrixWorldNeedsUpdate set. `visitRun`, when given,
   * gets a replayed walk's nodes all at once instead of `visit` one by one.
   */
  updateVisibleMatrixWorldAndVisitCached(visit: (node: Node) => void, replay: (node: Node) => boolean | null, visitRun?: (run: WalkRun) => void): void {
    if (this._visible === false) return;
    if (this._matrixAutoUpdate) this.autoUpdateMatrix();
    const cache = this._visitCache;
    if (cache !== null && this._changedIn < cache.epoch && !this.walkStale(undefined)) {
      if (visitRun !== undefined) { visitRun(cache); return; }
      const nodes = cache.nodes;
      for (let i = 0, l = nodes.length; i < l; i++) visit(nodes[i]);
      return;
    }
    const epoch = Node.changeEpoch;
    const stale = this.walkStale(undefined);
    const still = !stale && this._changedIn < this._visitedIn;
    this._visitedIn = epoch;
    if (!still) {
      this._visitCache = null;
      if (stale) this.composeWorld();
      visit(this);
      const children = this.children;
      for (let i = 0, l = children.length; i < l; i++) children[i].updateVisibleMatrixWorldAndVisitCached(visit, replay, visitRun);
      return;
    }
    const kept: Node[] = [];
    let cacheable = true;
    this.updateVisibleMatrixWorldAndVisit((node) => {
      visit(node);
      if (!cacheable) return;
      const again = replay(node);
      if (again === null) cacheable = false;
      else if (again) kept.push(node);
    });
    // Valid while nothing is stamped with this epoch or later: a change made
    // during this walk (a first compose) or after it walks again next time.
    this._visitCache = cacheable ? { epoch, nodes: kept, collected: null } : null;
  }

  /**
   * updateVisibleMatrixWorldAndVisit for this node, then each child's subtree
   * through {@link updateVisibleMatrixWorldAndVisitCached}: a scene whose
   * children are its rooms.
   */
  updateVisibleMatrixWorldAndVisitChildrenCached(visit: (node: Node) => void, replay: (node: Node) => boolean | null, visitRun?: (run: WalkRun) => void): void {
    if (this._visible === false) return;
    if (this._matrixAutoUpdate) this.autoUpdateMatrix();
    if (this.walkStale(undefined)) this.composeWorld();
    visit(this);
    const children = this.children;
    for (let i = 0, l = children.length; i < l; i++) children[i].updateVisibleMatrixWorldAndVisitCached(visit, replay, visitRun);
  }

  updateWorldMatrix(updateParents?: boolean, updateChildren?: boolean, force = false): void {
    const parent = this.parent;
    if (updateParents === true && parent !== null) parent.updateWorldMatrix(true, false);
    if (this._matrixAutoUpdate) this.autoUpdateMatrix();
    if (this.worldStale(force)) {
      this.composeWorld();
      force = true;
    }
    if (updateChildren === true) {
      const children = this.children;
      for (let i = 0, l = children.length; i < l; i++) children[i].updateWorldMatrix(false, true, force);
    }
  }
}

/** A grouping node with no geometry. */
export class Group extends Node {
  readonly isGroup = true;
  type = 'Group';
}

/** Root of a renderable graph. */
export class Scene extends Node {
  readonly isScene = true;
  type = 'Scene';
}
