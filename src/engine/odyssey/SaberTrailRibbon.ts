import { Matrix4, Quaternion, Vector3 } from "@math";

/** Blade poses kept in the history ring. */
export const SABER_RIBBON_CAPACITY = 20;
/** Points along the blade in each swept line. */
export const SABER_RIBBON_PROFILE_COUNT = 4;
/**
 * The saber card is two strips that meet on the blade's centre line: vertices
 * 0-3 and 88-91 run up that line, 4-7 and 92-95 run up the two glow edges.
 */
export const SABER_RIBBON_LEADING_CORE = 0;
export const SABER_RIBBON_LEADING_EDGE = 4;
export const SABER_RIBBON_TRAILING_CORE = 88;
export const SABER_RIBBON_TRAILING_EDGE = 92;
/**
 * Poses older than this drop off the tail (the newest two always stay).
 */
export const SABER_RIBBON_LIFE = 0.012;
/** Poses age at least this much a frame, so the trail stays as thick at high frame rates. */
export const SABER_RIBBON_MIN_STEP = 0.01;
/** Seconds between swept slices. */
export const SABER_RIBBON_SLICE = 0.001;
/** Slices swept behind the blade, and again ahead of it. */
export const SABER_RIBBON_MAX_SLICES = 11;
/** A blade that moves further than this in one update starts a new trail. */
export const SABER_RIBBON_JUMP = 1;
/** A glow edge streams out along the swing once its line moves this much of the glow width in a slice. */
const STREAM_FRACTION = 0.5;

const MAX_ROWS = 2 * (SABER_RIBBON_MAX_SLICES + 2);
const VERTEX_COUNT = MAX_ROWS * SABER_RIBBON_PROFILE_COUNT;
const QUADS_PER_GAP = SABER_RIBBON_PROFILE_COUNT - 1;
const INDEX_COUNT = (MAX_ROWS - 1) * QUADS_PER_GAP * 6;

interface Pose { position: Vector3; orientation: Quaternion }

const pose = (): Pose => ({ position: new Vector3(), orientation: new Quaternion() });

const _v = new Vector3();
const _a = new Vector3();
const _b = new Vector3();
const _arc = new Quaternion();
const _scale = new Vector3();
const _refPos = new Vector3();
const _invRefQuat = new Quaternion();

/**
 * Lightsaber swing trail, renderer free. Each update records where the blade
 * is (when it has moved) and ages what it recorded before. While at least
 * two poses are held the blade is drawn as this ribbon instead of its mesh:
 * the centre line swept back through the recent poses in thin time slices
 * and forward along the swing's current motion, each end finished with a
 * strip of glow edge. When the blade is still the ribbon goes away and the
 * mesh shows again.
 *
 * `positions` are in the blade's space at the last update (draw the ribbon
 * with the blade's world matrix); `indices` never change; draw the first
 * `indexCount` indices while `active`.
 */
export class SaberTrailRibbon {
  readonly positions = new Float32Array(VERTEX_COUNT * 3);
  readonly uvs = new Float32Array(VERTEX_COUNT * 2);
  readonly indices = new Uint16Array(INDEX_COUNT);
  /** Indices to draw (0 when inactive). */
  indexCount = 0;
  /** The last update laid the rows out differently, and so rewrote `uvs`. */
  uvsChanged = false;
  /** The blade is moving: draw the ribbon in place of the blade mesh. */
  active = false;

  private readonly leadingCore: Vector3[] = [];
  private readonly trailingCore: Vector3[] = [];
  private readonly uvSets: Record<'leadingCore' | 'leadingEdge' | 'trailingCore' | 'trailingEdge', number[]>;
  /** From the centre line out to a glow edge, in blade space. */
  private readonly edgeOffset = new Vector3();
  private readonly edgeWidth: number;
  /** Direction up the blade, for turning the swing ahead. */
  private readonly bladeAxis = new Vector3(0, 0, 1);

  private readonly history: Pose[] = Array.from({ length: SABER_RIBBON_CAPACITY }, pose);
  private readonly ages = new Float32Array(SABER_RIBBON_CAPACITY);
  /** Slot the next pose goes into. */
  private head = 0;
  private count = 0;
  private readonly lastPosition = new Vector3();
  private hasLastPosition = false;
  private readonly current = pose();
  private readonly behind: Pose[] = Array.from({ length: SABER_RIBBON_MAX_SLICES + 1 }, pose);
  private readonly ahead: Pose[] = Array.from({ length: SABER_RIBBON_MAX_SLICES + 1 }, pose);
  private readonly scratch = [pose(), pose(), pose()];
  /** The rows ahead and behind `uvs` were written for. */
  private uvRowsAhead = -1;
  private uvRowsBehind = -1;

  /** Vertices and UVs are the saber node's streams (176 vertices). */
  constructor(vertices: ArrayLike<number>, uvs: ArrayLike<number>) {
    const vertexAt = (i: number) => new Vector3(vertices[i * 3] ?? 0, vertices[i * 3 + 1] ?? 0, vertices[i * 3 + 2] ?? 0);
    const uvsFrom = (first: number) => {
      const out: number[] = [];
      for (let i = 0; i < SABER_RIBBON_PROFILE_COUNT; i++) out.push(uvs[(first + i) * 2] ?? 0, uvs[(first + i) * 2 + 1] ?? 0);
      return out;
    };
    for (let i = 0; i < SABER_RIBBON_PROFILE_COUNT; i++) {
      this.leadingCore.push(vertexAt(SABER_RIBBON_LEADING_CORE + i));
      this.trailingCore.push(vertexAt(SABER_RIBBON_TRAILING_CORE + i));
    }
    this.uvSets = {
      leadingCore: uvsFrom(SABER_RIBBON_LEADING_CORE),
      leadingEdge: uvsFrom(SABER_RIBBON_LEADING_EDGE),
      trailingCore: uvsFrom(SABER_RIBBON_TRAILING_CORE),
      trailingEdge: uvsFrom(SABER_RIBBON_TRAILING_EDGE),
    };
    this.edgeOffset.subVectors(vertexAt(SABER_RIBBON_LEADING_EDGE), this.leadingCore[0]);
    this.edgeWidth = this.edgeOffset.length();
    const axis = _v.subVectors(this.leadingCore[SABER_RIBBON_PROFILE_COUNT - 1], this.leadingCore[0]);
    if (axis.lengthSq() > 1e-12) this.bladeAxis.copy(axis).normalize();

    let ii = 0;
    for (let row = 0; row < MAX_ROWS - 1; row++) {
      const a = row * SABER_RIBBON_PROFILE_COUNT;
      const b = a + SABER_RIBBON_PROFILE_COUNT;
      for (let i = 0; i < QUADS_PER_GAP; i++) {
        this.indices.set([a + i, b + i, a + i + 1, a + i + 1, b + i, b + i + 1], ii);
        ii += 6;
      }
    }
  }

  /** Poses held (for tests and debugging). */
  get samples(): number {
    return this.count;
  }

  /**
   * Advance by `delta` seconds with the blade at `matrixWorld` (a zero delta
   * records a move without ageing anything); returns true when the ribbon
   * changed.
   */
  update(delta: number, matrixWorld: Matrix4): boolean {
    const wasActive = this.active;
    this.uvsChanged = false;
    if (delta > 0) this.age(Math.max(delta, SABER_RIBBON_MIN_STEP));
    matrixWorld.decompose(this.current.position, this.current.orientation, _scale);
    if (!this.hasLastPosition || !this.current.position.equals(this.lastPosition)) {
      if (this.hasLastPosition && this.current.position.distanceTo(this.lastPosition) > SABER_RIBBON_JUMP) this.clear();
      this.lastPosition.copy(this.current.position);
      this.hasLastPosition = true;
      this.record(this.current);
    }
    this.active = this.count >= 2;
    if (this.active) this.rebuild();
    else this.indexCount = 0;
    return this.active || wasActive;
  }

  /** Forget the history; the next update starts fresh. */
  reset(): void {
    this.clear();
    this.hasLastPosition = false;
    this.active = false;
    this.indexCount = 0;
  }

  private clear(): void {
    this.head = 0;
    this.count = 0;
  }

  private slot(back: number): number {
    return (this.head - 1 - back + 2 * SABER_RIBBON_CAPACITY) % SABER_RIBBON_CAPACITY;
  }

  private age(step: number): void {
    for (let n = 0; n < this.count; n++) this.ages[this.slot(n)] += step;
    while (this.count > 1 && this.ages[this.slot(this.count - 1)] > SABER_RIBBON_LIFE) this.count--;
  }

  private record(at: Pose): void {
    const target = this.history[this.head];
    target.position.copy(at.position);
    target.orientation.copy(at.orientation);
    this.ages[this.head] = 0;
    this.head = (this.head + 1) % SABER_RIBBON_CAPACITY;
    this.count = Math.min(this.count + 1, SABER_RIBBON_CAPACITY);
  }

  /** Thin slices back through the history, newest first; returns how many poses were written. */
  private sweepBehind(): number {
    let rows = 0;
    copyPose(this.behind[rows++], this.history[this.slot(0)]);
    for (let n = 1; n < this.count && rows <= SABER_RIBBON_MAX_SLICES; n++) {
      const newer = this.history[this.slot(n - 1)];
      const older = this.history[this.slot(n)];
      const span = this.ages[this.slot(n)] - this.ages[this.slot(n - 1)];
      if (!(span > 0)) continue;
      const step = SABER_RIBBON_SLICE / span;
      for (let t = step; t < 1 && rows <= SABER_RIBBON_MAX_SLICES; t += step) {
        blendPose(this.behind[rows++], newer, older, t);
      }
    }
    return rows;
  }

  /**
   * Thin slices carrying the swing on ahead: the last move between poses is
   * repeated (turning the blade as it last turned) for as long as the
   * history behind spans, up to the slice limit.
   */
  private sweepAhead(): number {
    const [from, to, next] = this.scratch;
    copyPose(from, this.history[this.slot(1)]);
    copyPose(to, this.history[this.slot(0)]);
    let rows = 0;
    copyPose(this.ahead[rows++], to);
    for (let n = 1; n < this.count && rows <= SABER_RIBBON_MAX_SLICES; n++) {
      const span = this.ages[this.slot(n)] - this.ages[this.slot(n - 1)];
      next.position.copy(to.position).multiplyScalar(2).sub(from.position);
      _a.copy(this.bladeAxis).applyQuaternion(from.orientation);
      _b.copy(this.bladeAxis).applyQuaternion(to.orientation);
      _arc.setFromUnitVectors(_a, _b);
      next.orientation.copy(to.orientation).premultiply(_arc).normalize();
      if (span > 0) {
        const step = SABER_RIBBON_SLICE / span;
        for (let t = step; t < 1 && rows <= SABER_RIBBON_MAX_SLICES; t += step) {
          blendPose(this.ahead[rows++], to, next, t);
        }
      }
      copyPose(from, to);
      copyPose(to, next);
    }
    return rows;
  }

  private rebuild(): void {
    _refPos.copy(this.current.position);
    _invRefQuat.copy(this.current.orientation).invert();
    const behindRows = this.sweepBehind();
    const aheadRows = this.sweepAhead();

    // A row's place alone says which part of the card it shows.
    this.uvsChanged = aheadRows !== this.uvRowsAhead || behindRows !== this.uvRowsBehind;
    this.uvRowsAhead = aheadRows;
    this.uvRowsBehind = behindRows;

    // Rows run from the leading glow, through the swept centre line, to the trailing glow.
    let row = 0;
    row = this.writeEdge(row, this.ahead, aheadRows, this.leadingCore, -1, this.uvSets.leadingEdge);
    for (let r = aheadRows - 1; r >= 0; r--) this.writeLine(row++, this.ahead[r], this.leadingCore, this.uvSets.leadingCore);
    for (let r = 0; r < behindRows; r++) this.writeLine(row++, this.behind[r], this.trailingCore, this.uvSets.trailingCore);
    row = this.writeEdge(row, this.behind, behindRows, this.trailingCore, 1, this.uvSets.trailingEdge);
    this.indexCount = (row - 1) * QUADS_PER_GAP * 6;
  }

  /** A pose seen from the blade as it is now: its points then need one turn each. */
  private toBladeSpace(out: Float64Array, at: Pose): void {
    const p = at.position, o = at.orientation, r = _invRefQuat;
    const rx = r.x, ry = r.y, rz = r.z, rw = r.w;
    const x = p.x - _refPos.x, y = p.y - _refPos.y, z = p.z - _refPos.z;
    const tx = 2 * (ry * z - rz * y), ty = 2 * (rz * x - rx * z), tz = 2 * (rx * y - ry * x);
    out[0] = x + rw * tx + ry * tz - rz * ty;
    out[1] = y + rw * ty + rz * tx - rx * tz;
    out[2] = z + rw * tz + rx * ty - ry * tx;
    const ox = o.x, oy = o.y, oz = o.z, ow = o.w;
    out[3] = rx * ow + rw * ox + ry * oz - rz * oy;
    out[4] = ry * ow + rw * oy + rz * ox - rx * oz;
    out[5] = rz * ow + rw * oz + rx * oy - ry * ox;
    out[6] = rw * ow - rx * ox - ry * oy - rz * oz;
  }

  private writeUvs(row: number, uvs: number[]): void {
    if (this.uvsChanged) this.uvs.set(uvs, row * SABER_RIBBON_PROFILE_COUNT * 2);
  }

  private writeLine(row: number, at: Pose, line: Vector3[], uvs: number[]): void {
    const local = _local, out = this.positions;
    this.toBladeSpace(local, at);
    const px = local[0], py = local[1], pz = local[2], qx = local[3], qy = local[4], qz = local[5], qw = local[6];
    let to = row * SABER_RIBBON_PROFILE_COUNT * 3;
    for (let i = 0; i < SABER_RIBBON_PROFILE_COUNT; i++, to += 3) {
      const { x, y, z } = line[i];
      const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
      out[to] = x + qw * tx + qy * tz - qz * ty + px;
      out[to + 1] = y + qw * ty + qz * tx - qx * tz + py;
      out[to + 2] = z + qw * tz + qx * ty - qy * tx + pz;
    }
    this.writeUvs(row, uvs);
  }

  /**
   * The glow edge past the far end of a sweep. Each point streams a glow
   * width out along its last slice when it moved fast enough, else it sits
   * where the blade's own edge would (`side` picks which edge).
   */
  private writeEdge(row: number, poses: Pose[], rows: number, line: Vector3[], side: 1 | -1, uvs: number[]): number {
    const end = _local, before = _before;
    this.toBladeSpace(end, poses[rows - 1]);
    this.toBladeSpace(before, poses[Math.max(0, rows - 2)]);
    for (let i = 0; i < SABER_RIBBON_PROFILE_COUNT; i++) {
      placeAt(_a, line[i], end);
      placeAt(_b, line[i], before);
      const motion = _b.subVectors(_a, _b);
      const moved = motion.length();
      if (moved > 0 && moved >= STREAM_FRACTION * this.edgeWidth) _a.addScaledVector(motion, this.edgeWidth / moved);
      else _a.addScaledVector(this.edgeOffset, side);
      _a.toArray(this.positions, (row * SABER_RIBBON_PROFILE_COUNT + i) * 3);
    }
    this.writeUvs(row, uvs);
    return row + 1;
  }
}

/** Poses in blade space: a position, then an orientation. */
const _local = new Float64Array(7);
const _before = new Float64Array(7);

/** `point` turned and moved by a blade-space pose. */
function placeAt(out: Vector3, point: Vector3, at: Float64Array): void {
  const { x, y, z } = point, qx = at[3], qy = at[4], qz = at[5], qw = at[6];
  const tx = 2 * (qy * z - qz * y), ty = 2 * (qz * x - qx * z), tz = 2 * (qx * y - qy * x);
  out.x = x + qw * tx + qy * tz - qz * ty + at[0];
  out.y = y + qw * ty + qz * tx - qx * tz + at[1];
  out.z = z + qw * tz + qx * ty - qy * tx + at[2];
}

function copyPose(out: Pose, from: Pose): void {
  out.position.copy(from.position);
  out.orientation.copy(from.orientation);
}

function blendPose(out: Pose, a: Pose, b: Pose, t: number): void {
  out.position.lerpVectors(a.position, b.position, t);
  out.orientation.slerpQuaternions(a.orientation, b.orientation, t);
}
