import { Matrix4, Quaternion, Vector3 } from "@math";

/** Ring of blade poses kept for the ribbon. */
export const SABER_RIBBON_CAPACITY = 20;
/** Vertices in the blade cross-section the ribbon sweeps. */
export const SABER_RIBBON_PROFILE_COUNT = 4;
/** First saber vertex of that cross-section. */
export const SABER_RIBBON_PROFILE_VERT = 88;
/** Seconds between history samples. */
export const SABER_RIBBON_SAMPLE_INTERVAL = 0.012;
/** History older than this drops off the tail. */
export const SABER_RIBBON_MAX_AGE = SABER_RIBBON_SAMPLE_INTERVAL * 4;

const MAX_CATCH_UP_SAMPLES = 4;
/** A longer frame (hitch, teleport, paused) restarts the ribbon. */
const MAX_DELTA = 0.1;
const POSITION_EPSILON_SQ = 1e-7;
const ROTATION_EPSILON = 1e-6;
const TIP_EPSILON_SQ = 2.5e-7;
/** Point near the blade tip whose motion decides whether the blade moved. */
const TIP_LOCAL = new Vector3(0, 0, 0.9);
/** History samples needed before the ribbon shows. */
const MIN_ACTIVE_SAMPLES = 2;

const VERTEX_COUNT = (SABER_RIBBON_CAPACITY + 1) * SABER_RIBBON_PROFILE_COUNT;
const INDEX_COUNT = SABER_RIBBON_CAPACITY * SABER_RIBBON_PROFILE_COUNT * 6;

const _v = new Vector3();
const _p = new Vector3();
const _q = new Quaternion();
const _refPos = new Vector3();
const _refQuat = new Quaternion();
const _refScale = new Vector3();
const _invRefQuat = new Quaternion();

/**
 * Lightsaber swing trail, renderer free: blade poses sampled at a fixed
 * interval (interpolated between frames, only while the blade moves), aged
 * out after SABER_RIBBON_MAX_AGE, and swept into a ribbon of the blade's
 * cross-section from the oldest pose to the live one.
 *
 * `positions` are in the blade's space at the last update (draw the ribbon
 * with the blade's world matrix); `uvs` and `indices` never change; draw the
 * first `indexCount` indices while `active`.
 */
export class SaberTrailRibbon {
  readonly positions = new Float32Array(VERTEX_COUNT * 3);
  readonly uvs = new Float32Array(VERTEX_COUNT * 2);
  readonly indices = new Uint16Array(INDEX_COUNT);
  /** Indices to draw (0 when inactive). */
  indexCount = 0;
  /** Enough history to show a ribbon. */
  active = false;

  private readonly profile = new Float32Array(SABER_RIBBON_PROFILE_COUNT * 3);
  private readonly samplePositions = new Float32Array(SABER_RIBBON_CAPACITY * 3);
  private readonly sampleOrientations = new Float32Array(SABER_RIBBON_CAPACITY * 4);
  private readonly sampleTimes = new Float32Array(SABER_RIBBON_CAPACITY);
  private writeIndex = 0;
  private sampleCount = 0;
  private time = 0;
  private accumulator = 0;
  private initialized = false;
  private readonly prevPosition = new Vector3();
  private readonly prevOrientation = new Quaternion();
  private readonly prevTip = new Vector3();
  private readonly position = new Vector3();
  private readonly orientation = new Quaternion();
  private readonly scale = new Vector3();
  private readonly tip = new Vector3();

  /** The cross-section comes from saber vertices SABER_RIBBON_PROFILE_VERT.. and their UVs. */
  constructor(vertices: ArrayLike<number>, uvs: ArrayLike<number>) {
    const vertexCount = Math.floor(vertices.length / 3);
    const base = Math.min(SABER_RIBBON_PROFILE_VERT, Math.max(0, vertexCount - SABER_RIBBON_PROFILE_COUNT));
    const profileUvs: number[] = [];
    for (let i = 0; i < SABER_RIBBON_PROFILE_COUNT; i++) {
      for (let k = 0; k < 3; k++) this.profile[i * 3 + k] = vertices[(base + i) * 3 + k] ?? 0;
      profileUvs.push(uvs[(base + i) * 2] ?? 0, uvs[(base + i) * 2 + 1] ?? 0);
    }
    for (let slot = 0; slot <= SABER_RIBBON_CAPACITY; slot++) {
      for (let i = 0; i < SABER_RIBBON_PROFILE_COUNT; i++) {
        const dst = (slot * SABER_RIBBON_PROFILE_COUNT + i) * 2;
        this.uvs[dst] = profileUvs[i * 2];
        this.uvs[dst + 1] = profileUvs[i * 2 + 1];
      }
    }
    let ii = 0;
    for (let slot = 0; slot < SABER_RIBBON_CAPACITY; slot++) {
      const curr = (slot + 1) * SABER_RIBBON_PROFILE_COUNT;
      const prev = slot * SABER_RIBBON_PROFILE_COUNT;
      for (let i = 0; i < SABER_RIBBON_PROFILE_COUNT; i++) {
        const j = (i + 1) % SABER_RIBBON_PROFILE_COUNT;
        this.indices.set([curr + i, curr + j, prev + i, curr + j, prev + j, prev + i], ii);
        ii += 6;
      }
    }
  }

  /** History samples held (for tests and debugging). */
  get samples(): number {
    return this.sampleCount;
  }

  /**
   * Advance by `delta` seconds with the blade at `matrixWorld`; returns true
   * when the ribbon (positions, indexCount or active) changed.
   */
  update(delta: number, matrixWorld: Matrix4): boolean {
    if (delta > MAX_DELTA) {
      this.reset(matrixWorld);
      return true;
    }
    const dt = Math.max(0, delta);
    this.time += dt;
    let changed = false;
    while (this.sampleCount > 1) {
      const oldest = this.oldestIndex();
      if (this.time - this.sampleTimes[oldest] <= SABER_RIBBON_MAX_AGE) break;
      this.sampleCount--;
      changed = true;
    }
    matrixWorld.decompose(this.position, this.orientation, this.scale);
    this.tip.copy(TIP_LOCAL).applyQuaternion(this.orientation).add(this.position);

    if (!this.initialized) {
      this.initialized = true;
      this.rememberPose();
      this.push(this.position, this.orientation, this.time);
      this.rebuild(matrixWorld);
      return true;
    }

    const moved = this.tip.distanceToSquared(this.prevTip) > TIP_EPSILON_SQ
      || this.position.distanceToSquared(this.prevPosition) > POSITION_EPSILON_SQ
      || 1 - Math.abs(this.orientation.dot(this.prevOrientation)) > ROTATION_EPSILON;
    const before = this.accumulator;
    this.accumulator += dt;
    if (moved) {
      changed = true;
      let offset = SABER_RIBBON_SAMPLE_INTERVAL - before;
      for (let n = 0; offset <= dt && n < MAX_CATCH_UP_SAMPLES; n++) {
        const alpha = dt > 0 ? offset / dt : 1;
        _p.lerpVectors(this.prevPosition, this.position, alpha);
        _q.slerpQuaternions(this.prevOrientation, this.orientation, alpha);
        this.push(_p, _q, this.time - dt + offset);
        offset += SABER_RIBBON_SAMPLE_INTERVAL;
      }
    }
    this.accumulator %= SABER_RIBBON_SAMPLE_INTERVAL;
    this.rememberPose();
    if (changed) this.rebuild(matrixWorld);
    return changed;
  }

  /** Drop the history; with a pose, restart from it. */
  reset(matrixWorld?: Matrix4): void {
    this.writeIndex = 0;
    this.sampleCount = 0;
    this.accumulator = 0;
    if (matrixWorld) {
      matrixWorld.decompose(this.position, this.orientation, this.scale);
      this.tip.copy(TIP_LOCAL).applyQuaternion(this.orientation).add(this.position);
      this.rememberPose();
      this.initialized = true;
      this.push(this.position, this.orientation, this.time);
      this.rebuild(matrixWorld);
    } else {
      this.initialized = false;
      this.active = false;
      this.indexCount = 0;
    }
  }

  private rememberPose(): void {
    this.prevPosition.copy(this.position);
    this.prevOrientation.copy(this.orientation);
    this.prevTip.copy(this.tip);
  }

  private push(position: Vector3, orientation: Quaternion, time: number): void {
    const slot = this.writeIndex;
    this.samplePositions.set([position.x, position.y, position.z], slot * 3);
    this.sampleOrientations.set([orientation.x, orientation.y, orientation.z, orientation.w], slot * 4);
    this.sampleTimes[slot] = time;
    this.writeIndex = (slot + 1) % SABER_RIBBON_CAPACITY;
    this.sampleCount = Math.min(this.sampleCount + 1, SABER_RIBBON_CAPACITY);
  }

  private oldestIndex(): number {
    return (this.writeIndex - this.sampleCount + SABER_RIBBON_CAPACITY) % SABER_RIBBON_CAPACITY;
  }

  /** History oldest → newest, then the live pose, in the blade's current space. */
  private rebuild(matrixWorld: Matrix4): void {
    this.active = this.sampleCount >= MIN_ACTIVE_SAMPLES;
    if (!this.active) {
      this.indexCount = 0;
      return;
    }
    matrixWorld.decompose(_refPos, _refQuat, _refScale);
    _invRefQuat.copy(_refQuat).invert();
    const oldest = this.oldestIndex();
    for (let s = 0; s < this.sampleCount; s++) {
      const slot = (oldest + s) % SABER_RIBBON_CAPACITY;
      _p.fromArray(this.samplePositions, slot * 3);
      _q.fromArray(this.sampleOrientations, slot * 4);
      this.writeProfile(s * SABER_RIBBON_PROFILE_COUNT, _p, _q);
    }
    this.writeProfile(this.sampleCount * SABER_RIBBON_PROFILE_COUNT, this.position, this.orientation);
    this.indexCount = this.sampleCount * SABER_RIBBON_PROFILE_COUNT * 6;
  }

  private writeProfile(vertexBase: number, position: Vector3, orientation: Quaternion): void {
    for (let i = 0; i < SABER_RIBBON_PROFILE_COUNT; i++) {
      _v.fromArray(this.profile, i * 3).applyQuaternion(orientation).add(position).sub(_refPos).applyQuaternion(_invRefQuat);
      _v.toArray(this.positions, (vertexBase + i) * 3);
    }
  }
}
