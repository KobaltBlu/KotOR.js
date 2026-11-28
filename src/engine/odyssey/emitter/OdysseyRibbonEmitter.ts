import { Vector3, type Matrix4 } from "@math";
import type { OdysseyModelNodeEmitter } from "@engine/odyssey/OdysseyModelNodeEmitter";
import { EMITTER_MAX_DT, OdysseyParticleEmitter, type EmitterEnvironment } from "@engine/odyssey/emitter/OdysseyParticleEmitter";

/** Floats per ribbon sample record. */
export const RIBBON_SAMPLE_FLOATS = 8;
/** xyz world-space centre. */
export const RIBBON_CENTER = 0;
/** 0..1 position on the size / colour / alpha curves. */
export const RIBBON_LIFE = 3;
/** Width multiplier (lightning branches are thinner). */
export const RIBBON_SIZE_SCALE = 4;
/** 1 on the last sample of a strip: no segment joins it to the next sample. */
export const RIBBON_STRIP_END = 5;
/** Texture v along the strip. */
export const RIBBON_V = 6;

export const LINKED_MIN_SAMPLES = 32;
export const LINKED_MAX_SAMPLES = 512;
export const LIGHTNING_MAX_SAMPLES = 64;
const LIGHTNING_MAX_CPS = 32;
const LIGHTNING_MAX_BRANCHES = 8;
const DEG2RAD = 0.017453292;

interface LightningBranch {
  attachIndex: number;
  sampleCount: number;
  sizeScale: number;
  /** Long branches end on the bolt's target. */
  trackTarget: boolean;
  end: Vector3;
  midU: Float32Array;
  midV: Float32Array;
}

const _pos = new Vector3();
const _scale = new Vector3();
const _bolt = new Vector3();
const _u = new Vector3();
const _v = new Vector3();

/**
 * Linked-trail and lightning emitters, renderer free. Both draw a
 * camera-facing ribbon through a list of world-space samples; `tick` fills
 * `samples` (RIBBON_SAMPLE_FLOATS each, `sampleCount` of them) and the
 * renderer draws one quad per pair of neighbouring samples in a strip.
 *
 * Linked trails drop a sample at the emitter every 1/birthRate seconds (or
 * birthRate per world unit travelled for trail spawn), into a ring that
 * recycles the oldest; each sample ages towards its lifeExp, which drives
 * the size and colour curves.
 *
 * Lightning runs from the emitter to `lightningTarget` (its reference node): a zigzag
 * of birthRate samples (or |bolt| × subDiv + 2 when birthRate is 0) bent
 * through jittered Hermite control points, re-rolled every lightningDelay /
 * controlPTDelay seconds, with up to branchCount random side branches.
 * Without a target nothing is drawn.
 */
export class OdysseyRibbonEmitter extends OdysseyParticleEmitter {
  readonly lightning: boolean;
  /** Lightning end point (the reference node's world position), null when unwired. */
  lightningTarget: Vector3 | null = null;
  samples = new Float32Array(0);
  sampleCount = 0;

  // Linked ring.
  private ringCenters = new Float32Array(0);
  private ringAges = new Float32Array(0);
  private ringMaxAges = new Float32Array(0);
  private ringCapacity = 0;
  private ringHead = 0;
  private ringSpawns = 0;
  private ribbonTimer = 0;
  private ribbonTrailAccum = 0;
  private hasRibbonTrailPos = false;
  private readonly ribbonTrailPos = new Vector3();

  // Lightning.
  private midU = new Float32Array(0);
  private midV = new Float32Array(0);
  private zigzagCount = 0;
  private zigzagTimer = 0;
  private cpU = new Float32Array(0);
  private cpV = new Float32Array(0);
  private cpCount = 0;
  private cpTimer = 0;
  private cpPositions = new Float32Array(0);
  private cpTangents = new Float32Array(0);
  private centers = new Float32Array(0);
  private branches: LightningBranch[] = [];
  private activeBranches = 0;

  constructor(node: OdysseyModelNodeEmitter, random: () => number = Math.random) {
    super(node, random);
    this.lightning = node.updateMode === 'Lightning';
    this.ribbonTimer = this.birthRate > 0 ? 1 / this.birthRate : 1;
  }

  /** Emitters drawn as ribbons: linked trails and lightning. */
  static supportsRibbon(node: OdysseyModelNodeEmitter): boolean {
    return node.renderMode === 'Linked' || node.updateMode === 'Lightning';
  }

  /** Samples the record buffer must hold. */
  get sampleCapacity(): number {
    if (this.lightning) return LIGHTNING_MAX_SAMPLES * (1 + LIGHTNING_MAX_BRANCHES);
    return this.linkedCapacity();
  }

  override detonate(): void {
    super.detonate();
    this.resetRibbon();
  }

  override disable(): void {
    super.disable();
    this.resetRibbon();
  }

  override tick(delta: number, matrixWorld: Matrix4, env: EmitterEnvironment = {}): void {
    const dt = Math.min(delta > 0 ? delta : 1 / 30, EMITTER_MAX_DT);
    const step = this.step;
    matrixWorld.decompose(_pos, step.rotation, _scale);
    step.previousPosition.copy(step.position);
    step.position.copy(_pos);
    step.delta = dt;
    step.alpha = this.fadeAlpha(env.rootZ);
    if (this.lightning) this.tickLightning(dt);
    else this.tickLinked(dt);
  }

  protected override requiredCapacity(): number {
    return 0;
  }

  private resetRibbon(): void {
    this.ringHead = 0;
    this.ringSpawns = 0;
    this.ribbonTrailAccum = 0;
    this.hasRibbonTrailPos = false;
    if (!this.lightning) this.sampleCount = 0;
  }

  private ensureSamples(count: number): void {
    if (this.samples.length < count * RIBBON_SAMPLE_FLOATS) {
      this.samples = new Float32Array(Math.max(count, 8) * RIBBON_SAMPLE_FLOATS);
    }
  }

  private writeSample(index: number, centers: Float32Array, at: number, life: number, sizeScale: number, stripEnd: boolean, v: number): void {
    const o = index * RIBBON_SAMPLE_FLOATS;
    const s = this.samples;
    s[o] = centers[at * 3]; s[o + 1] = centers[at * 3 + 1]; s[o + 2] = centers[at * 3 + 2];
    s[o + RIBBON_LIFE] = life;
    s[o + RIBBON_SIZE_SCALE] = sizeScale;
    s[o + RIBBON_STRIP_END] = stripEnd ? 1 : 0;
    s[o + RIBBON_V] = v;
    s[o + 7] = 0;
  }

  // ---------------------------------------------------------------- linked

  private linkedCapacity(): number {
    const life = Math.max(1, Math.ceil(this.lifeExp >= 0 ? this.lifeExp : 1));
    const rate = Math.max(1, Math.ceil(this.birthRate || 0));
    return Math.min(LINKED_MAX_SAMPLES, Math.max(LINKED_MIN_SAMPLES, life * rate * 2));
  }

  /** Resize the ring, keeping the newest samples in order. */
  private ensureRing(capacity: number): void {
    if (capacity === this.ringCapacity) return;
    const live = Math.min(this.ringSpawns, this.ringCapacity);
    const keep = Math.min(live, capacity);
    const centers = new Float32Array(capacity * 3);
    const ages = new Float32Array(capacity);
    const maxAges = new Float32Array(capacity);
    for (let k = 0; k < keep; k++) {
      const slot = this.ringSlot(live - keep + k, live);
      centers[k * 3] = this.ringCenters[slot * 3];
      centers[k * 3 + 1] = this.ringCenters[slot * 3 + 1];
      centers[k * 3 + 2] = this.ringCenters[slot * 3 + 2];
      ages[k] = this.ringAges[slot];
      maxAges[k] = this.ringMaxAges[slot];
    }
    this.ringCenters = centers;
    this.ringAges = ages;
    this.ringMaxAges = maxAges;
    this.ringCapacity = capacity;
    this.ringSpawns = keep;
    this.ringHead = keep % capacity;
  }

  /** Ring slot of the k-th oldest of `live` samples. */
  private ringSlot(k: number, live: number): number {
    return this.ringSpawns >= this.ringCapacity ? (this.ringHead + k) % this.ringCapacity : k + (this.ringSpawns - live);
  }

  private tickLinked(dt: number): void {
    this.ensureRing(this.linkedCapacity());
    const cap = this.ringCapacity;
    const live = Math.min(this.ringSpawns, cap);
    for (let i = 0; i < live; i++) {
      const maxAge = this.ringMaxAges[i];
      const age = this.ringAges[i];
      this.ringAges[i] = maxAge >= 0 && age >= maxAge ? maxAge : age + dt;
    }

    this.ribbonTimer = Math.max(0, this.ribbonTimer - dt);
    let births = 0;
    if (this.node.spaceType === 1) {
      const pos = this.step.position;
      if (this.hasRibbonTrailPos) {
        this.ribbonTrailAccum += pos.distanceTo(this.ribbonTrailPos);
        const rate = this.birthRate;
        births = rate > 0 ? Math.floor(this.ribbonTrailAccum * rate) : 0;
        if (births > 0) this.ribbonTrailAccum -= births / rate;
      }
      this.ribbonTrailPos.copy(pos);
      this.hasRibbonTrailPos = true;
    } else if (this.birthRate > 0 && this.ribbonTimer <= 0) {
      births = 1;
    }
    if (this.disabled) births = 0;
    births = Math.min(births, cap);
    for (let b = 0; b < births; b++) this.spawnSample();
    if (this.ribbonTimer <= 0) this.ribbonTimer = this.birthRate > 0 ? 1 / this.birthRate : 1;

    const count = Math.min(this.ringSpawns, cap);
    if (count < 2) { this.sampleCount = 0; return; }
    this.ensureSamples(count);
    for (let k = 0; k < count; k++) {
      const slot = this.ringSlot(k, count);
      const life = this.lifeExp > 0 ? Math.min(1, Math.max(0, this.ringAges[slot] / this.lifeExp)) : k / count;
      this.writeSample(k, this.ringCenters, slot, life, 1, k === count - 1, 1 - k / count);
    }
    this.sampleCount = count;
  }

  private spawnSample(): void {
    const slot = this.ringHead % this.ringCapacity;
    const p = this.step.position;
    this.ringCenters[slot * 3] = p.x;
    this.ringCenters[slot * 3 + 1] = p.y;
    this.ringCenters[slot * 3 + 2] = p.z;
    this.ringAges[slot] = 0;
    this.ringMaxAges[slot] = this.lifeExp >= 0 ? this.lifeExp : 100;
    this.ringHead = (slot + 1) % this.ringCapacity;
    this.ringSpawns++;
  }

  // ------------------------------------------------------------- lightning

  private tickLightning(dt: number): void {
    const target = this.lightningTarget;
    const rate = Math.floor(this.birthRate);
    if (!target || (rate <= 0 && !(this.lightningSubDiv > 0))) {
      this.sampleCount = 0;
      this.activeBranches = 0;
      return;
    }
    const start = this.step.position;
    const dist = _bolt.subVectors(target, start).length();
    if (dist > 1e-6) _bolt.multiplyScalar(1 / dist); else _bolt.set(0, 0, 1);
    const count = Math.max(2, Math.min(LIGHTNING_MAX_SAMPLES, rate > 0 ? rate : Math.floor(dist * this.lightningSubDiv) + 2));

    _u.set(0, 0, 1).cross(_bolt);
    if (_u.lengthSq() < 1e-8) _u.set(1, 0, 0).cross(_bolt);
    _u.normalize();
    _v.crossVectors(_bolt, _u);

    this.zigzagTimer += dt;
    const zigzag = this.zigzagCount !== count || this.zigzagTimer >= Math.max(0, this.lightningDelay);
    if (zigzag) {
      this.zigzagTimer = 0;
      this.rollZigzag(count, dist);
      for (let b = 0; b < this.activeBranches; b++) this.rollBranchZigzag(this.branches[b]);
    }

    this.cpTimer += dt;
    const tangent = this.tangentLength > 0 ? this.tangentLength : (this.node.controlPTSmoothing || 0);
    const useCPs = this.controlPTCount > 0 || tangent > 0;
    const cpCount = useCPs ? Math.max(2, Math.min(LIGHTNING_MAX_CPS, Math.floor(dist * this.controlPTCount + 0.5) + 2)) : 2;
    const maxBranches = Math.min(LIGHTNING_MAX_BRANCHES, Math.max(0, this.node.branchCount || 0));
    const reshape = (useCPs && this.cpCount !== cpCount)
      || (maxBranches > 0 && this.branches.length < maxBranches)
      || (this.cpTimer >= Math.max(0, this.controlPTDelay) && (useCPs || maxBranches > 0));
    if (reshape) {
      this.cpTimer = 0;
      if (useCPs) this.rollControlPoints(cpCount);
      if (maxBranches > 0) this.rollBranches(maxBranches, count, dist, start, target);
      else this.activeBranches = 0;
    }

    if (this.centers.length < count * 3) this.centers = new Float32Array(count * 3);
    this.fillBolt(count, useCPs ? cpCount : 0, tangent, start, target, zigzag);

    let total = count;
    for (let b = 0; b < this.activeBranches; b++) total += this.branches[b].sampleCount;
    this.ensureSamples(total);
    for (let i = 0; i < count; i++) this.writeSample(i, this.centers, i, i / count, 1, i === count - 1, 1 - i / count);
    let at = count;
    for (let b = 0; b < this.activeBranches; b++) {
      const branch = this.branches[b];
      const a = Math.min(branch.attachIndex, count - 1);
      const end = branch.trackTarget ? target : branch.end;
      const centers = this.fillBranch(branch, this.centers[a * 3], this.centers[a * 3 + 1], this.centers[a * 3 + 2], end);
      const n = branch.sampleCount;
      for (let i = 0; i < n; i++) this.writeSample(at + i, centers, i, i / n, branch.sizeScale, i === n - 1, 1 - i / n);
      at += n;
    }
    this.sampleCount = total;
  }

  private randomSigned(): number {
    return this.random() < 0.5 ? 1 : -1;
  }

  /** Mid-sample offsets in the bolt's (u, v) plane: a tent of lightningRadius on a spinning axis, plus along-bolt jitter. */
  private rollZigzag(count: number, dist: number): void {
    if (this.midU.length < count) { this.midU = new Float32Array(count); this.midV = new Float32Array(count); }
    else { this.midU.fill(0); this.midV.fill(0); }
    this.zigzagCount = count;
    if (dist < 1e-6) return;
    const zigMax = Math.max(0, Math.floor(this.lightningZigZag));
    const radius = this.lightningRadius || 0;
    let angle = 0;
    for (let i = 1; i < count - 1; i++) {
      const t = i / count;
      const tent = t < 0.5 ? t + t : (1 - t) * 2;
      if (zigMax > 0) {
        const deg = Math.floor(this.random() * zigMax);
        angle += this.random() < 0.5 ? deg : 360 - deg;
      }
      const c = Math.cos(angle * DEG2RAD);
      const s = Math.sin(angle * DEG2RAD);
      // u spun about the bolt (u ⊥ bolt): u cos + v sin. The offsets live in
      // the (u, v) plane, so lightningScale's along-bolt jitter has no effect.
      const radial = tent * radius * this.random();
      this.midU[i] = c * radial;
      this.midV[i] = s * radial;
    }
  }

  /** ControlPTRadius jitter on the inner control points. */
  private rollControlPoints(cpCount: number): void {
    if (this.cpU.length < cpCount) { this.cpU = new Float32Array(cpCount); this.cpV = new Float32Array(cpCount); }
    else { this.cpU.fill(0); this.cpV.fill(0); }
    this.cpCount = cpCount;
    const radius = this.controlPTRadius || 0;
    if (!(radius > 0) || cpCount < 3) return;
    const cents = Math.max(1, Math.floor(radius * 100));
    for (let c = 1; c < cpCount - 1; c++) {
      const mag = Math.floor(this.random() * cents) * 0.01 * this.randomSigned();
      const angle = this.random() * Math.PI * 2;
      this.cpU[c] = Math.cos(angle) * mag;
      this.cpV[c] = Math.sin(angle) * mag;
    }
  }

  /** Bolt sample centres: a straight line or a Hermite curve through the control points, plus the zigzag. */
  private fillBolt(count: number, cpCount: number, tangent: number, start: Vector3, target: Vector3, zigzag: boolean): void {
    const out = this.centers;
    const denom = count - 1;
    if (cpCount < 2) {
      for (let i = 0; i < count; i++) {
        const t = i / denom;
        let x = start.x + (target.x - start.x) * t;
        let y = start.y + (target.y - start.y) * t;
        let z = start.z + (target.z - start.z) * t;
        if (i > 0 && i < count - 1) {
          const ou = this.midU[i], ov = this.midV[i];
          x += _u.x * ou + _v.x * ov; y += _u.y * ou + _v.y * ov; z += _u.z * ou + _v.z * ov;
        } else if (i === count - 1 && this.targetSize > 0 && zigzag) {
          const j = this.targetSize;
          x += (this.random() - 0.5) * j; y += (this.random() - 0.5) * j; z += (this.random() - 0.5) * j;
        }
        out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
      }
      return;
    }

    if (this.cpPositions.length < cpCount * 3) {
      this.cpPositions = new Float32Array(cpCount * 3);
      this.cpTangents = new Float32Array(cpCount * 3);
    }
    const cps = this.cpPositions;
    const tans = this.cpTangents;
    const cpDenom = cpCount - 1;
    for (let c = 0; c < cpCount; c++) {
      const t = c / cpDenom;
      let x = start.x + (target.x - start.x) * t;
      let y = start.y + (target.y - start.y) * t;
      let z = start.z + (target.z - start.z) * t;
      if (c > 0 && c < cpCount - 1) {
        const ou = this.cpU[c] || 0, ov = this.cpV[c] || 0;
        x += _u.x * ou + _v.x * ov; y += _u.y * ou + _v.y * ov; z += _u.z * ou + _v.z * ov;
      }
      cps[c * 3] = x; cps[c * 3 + 1] = y; cps[c * 3 + 2] = z;
    }
    // Start tangent along the emitter's Z, end tangent along the bolt.
    const q = this.step.rotation;
    let tx = 2 * (q.x * q.z + q.w * q.y) * tangent;
    let ty = 2 * (q.y * q.z - q.w * q.x) * tangent;
    let tz = (1 - 2 * (q.x * q.x + q.y * q.y)) * tangent;
    if (tx * tx + ty * ty + tz * tz < 1e-10) { tx = _bolt.x * tangent; ty = _bolt.y * tangent; tz = _bolt.z * tangent; }
    tans[0] = tx; tans[1] = ty; tans[2] = tz;
    const last = cpDenom * 3;
    tans[last] = _bolt.x * tangent; tans[last + 1] = _bolt.y * tangent; tans[last + 2] = _bolt.z * tangent;
    const spread = this.tangentSpread || 0;
    for (let c = 1; c < cpCount - 1; c++) {
      let dx = cps[(c + 1) * 3] - cps[(c - 1) * 3];
      let dy = cps[(c + 1) * 3 + 1] - cps[(c - 1) * 3 + 1];
      let dz = cps[(c + 1) * 3 + 2] - cps[(c - 1) * 3 + 2];
      const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (len > 1e-6) { dx = dx / len * tangent; dy = dy / len * tangent; dz = dz / len * tangent; }
      else { dx = _bolt.x * tangent; dy = _bolt.y * tangent; dz = _bolt.z * tangent; }
      if (spread > 0) {
        const yaw = (this.random() - 0.5) * spread * 2;
        const pitch = (this.random() - 0.5) * spread * 2;
        const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
        const rx = dx * cy + dz * sy;
        const rz = -dx * sy + dz * cy;
        const ry = -rx * sp + dy * cp;
        dx = rx * cp + dy * sp; dy = ry; dz = rz;
      }
      tans[c * 3] = dx; tans[c * 3 + 1] = dy; tans[c * 3 + 2] = dz;
    }
    for (let i = 0; i < count; i++) {
      const tb = i / denom;
      const seg = Math.min(cpDenom - 1, Math.floor(tb * cpDenom));
      const t = Math.min(1, (tb - seg / cpDenom) * cpDenom);
      const u = 1 - t;
      const a = u * u * u, b = 3 * t * u * u, c = 3 * u * t * t, d = t * t * t;
      const i0 = seg * 3, i1 = i0 + 3;
      let x = a * cps[i0] + b * (cps[i0] + tans[i0]) + c * (cps[i1] - tans[i1]) + d * cps[i1];
      let y = a * cps[i0 + 1] + b * (cps[i0 + 1] + tans[i0 + 1]) + c * (cps[i1 + 1] - tans[i1 + 1]) + d * cps[i1 + 1];
      let z = a * cps[i0 + 2] + b * (cps[i0 + 2] + tans[i0 + 2]) + c * (cps[i1 + 2] - tans[i1 + 2]) + d * cps[i1 + 2];
      if (i > 0 && i < count - 1) {
        const ou = this.midU[i], ov = this.midV[i];
        x += _u.x * ou + _v.x * ov; y += _u.y * ou + _v.y * ov; z += _u.z * ou + _v.z * ov;
      }
      out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
    }
  }

  /** Pick 0..maxBranches side branches: short ones fork off the bolt, long ones (scale > 0.5) run to the target. */
  private rollBranches(maxBranches: number, count: number, dist: number, start: Vector3, target: Vector3): void {
    while (this.branches.length < maxBranches) {
      this.branches.push({ attachIndex: 0, sampleCount: 2, sizeScale: 1, trackTarget: false, end: new Vector3(), midU: new Float32Array(0), midV: new Float32Array(0) });
    }
    this.activeBranches = Math.floor(this.random() * (maxBranches + 1));
    for (let i = 0; i < this.activeBranches; i++) {
      const branch = this.branches[i];
      const scale = Math.floor(this.random() * 80) * 0.01 + 0.1;
      branch.sizeScale = scale;
      branch.attachIndex = Math.min(count - 1, Math.max(1, Math.floor(count * scale)));
      const t = branch.attachIndex / Math.max(1, count - 1);
      const ax = start.x + (target.x - start.x) * t;
      const ay = start.y + (target.y - start.y) * t;
      const az = start.z + (target.z - start.z) * t;
      if (scale <= 0.5) {
        branch.trackTarget = false;
        const len = (Math.floor(this.random() * 75) * 0.01 + 0.25) * dist * 0.5;
        const yaw = Math.floor(this.random() * 360) * DEG2RAD;
        const pitch = -Math.floor(this.random() * 45) * DEG2RAD;
        const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
        // Spin the bolt's v axis: yaw about Z, then pitch about X.
        const x1 = _v.x * cy - _v.y * sy;
        const y1 = _v.x * sy + _v.y * cy;
        const z1 = _v.z;
        let dx = x1, dy = y1 * cp - z1 * sp, dz = y1 * sp + z1 * cp;
        const dl = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (dl > 1e-8) { dx /= dl; dy /= dl; dz /= dl; }
        const along = Math.floor(this.random() * 25) * 0.01 + 0.25;
        branch.end.set(
          ax + dx * len + (target.x - start.x) * along,
          ay + dy * len + (target.y - start.y) * along,
          az + dz * len + (target.z - start.z) * along);
      } else {
        branch.trackTarget = true;
        branch.end.copy(target);
      }
      const bd = Math.hypot(branch.end.x - ax, branch.end.y - ay, branch.end.z - az);
      branch.sampleCount = Math.max(2, Math.min(LIGHTNING_MAX_SAMPLES, Math.floor(bd * (this.lightningSubDiv || 0) + 2) || 2));
      this.rollBranchZigzag(branch);
    }
  }

  private rollBranchZigzag(branch: LightningBranch): void {
    const n = branch.sampleCount;
    if (branch.midU.length < n) { branch.midU = new Float32Array(n); branch.midV = new Float32Array(n); }
    else { branch.midU.fill(0); branch.midV.fill(0); }
    const radius = (this.lightningRadius || 0) * (branch.sizeScale || 1);
    for (let i = 1; i < n - 1; i++) {
      const t = i / n;
      const tent = t < 0.5 ? t + t : (1 - t) * 2;
      const angle = this.random() * Math.PI * 2;
      const mag = tent * radius * this.random();
      branch.midU[i] = Math.cos(angle) * mag;
      branch.midV[i] = Math.sin(angle) * mag;
    }
  }

  private branchCenters = new Float32Array(LIGHTNING_MAX_SAMPLES * 3);

  /** Branch sample centres from the bolt sample it forks at to its end. */
  private fillBranch(branch: LightningBranch, ax: number, ay: number, az: number, end: Vector3): Float32Array {
    const n = branch.sampleCount;
    const out = this.branchCenters;
    let dx = end.x - ax, dy = end.y - ay, dz = end.z - az;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (d > 1e-6) { dx /= d; dy /= d; dz /= d; }
    let ux = -dy, uy = dz, uz = -dx;
    let ul = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (ul < 1e-8) { ux = 0; uy = dz; uz = -dy; ul = Math.sqrt(ux * ux + uy * uy + uz * uz); }
    if (ul > 1e-8) { ux /= ul; uy /= ul; uz /= ul; }
    const vx = dy * uz - dz * uy, vy = dz * ux - dx * uz, vz = dx * uy - dy * ux;
    const denom = Math.max(1, n - 1);
    for (let i = 0; i < n; i++) {
      const t = i / denom;
      let x = ax + (end.x - ax) * t, y = ay + (end.y - ay) * t, z = az + (end.z - az) * t;
      if (i > 0 && i < n - 1) {
        const ou = branch.midU[i], ov = branch.midV[i];
        x += ux * ou + vx * ov; y += uy * ou + vy * ov; z += uz * ou + vz * ov;
      }
      out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
    }
    return out;
  }
}
