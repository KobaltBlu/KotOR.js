import { Quaternion, Vector3, type Matrix4 } from "@math";
import type { OdysseyModelNodeEmitter } from "@engine/odyssey/OdysseyModelNodeEmitter";
import { EMITTER_MAX_DT, OdysseyParticleEmitter, type EmitterEnvironment } from "@engine/odyssey/emitter/OdysseyParticleEmitter";
import {
  PARTICLE_AGE, PARTICLE_ALIVE, PARTICLE_FLOATS, PARTICLE_FRAME, PARTICLE_FRAME_CLOCK, PARTICLE_STATE,
  PARTICLE_STRIP_SCALE, PARTICLE_STRIP_START, SIM_FRAME_ANY, SIM_FRAME_RANDOM, SIM_SHEET_LOOP, stepSheetFrame,
} from "@engine/odyssey/emitter/emitterMotion";

const DEG2RAD = Math.PI / 180;
/** Emitter flag: each sheet step picks any frame. */
const SHEET_ANY_FRAME = 0x1000;
/** Both timers start past any delay, so the first tick shapes the bolt. */
const OVERDUE = 10000;

const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);
const AXIS_Z = new Vector3(0, 0, 1);

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _span = new Vector3();
const _spin = new Vector3();
const _scale = new Vector3();
const _q = new Quaternion();
const _qa = new Quaternion();

/** Unit length, or +X for a vector without one. */
function unit(v: Vector3): Vector3 {
  const length = v.length();
  return length < 1e-9 ? v.set(1, 0, 0) : v.multiplyScalar(1 / length);
}

/** The turn about Y by `roll`, then X by `pitch`, then Z by `yaw` (degrees). */
function yawPitchRoll(out: Quaternion, yaw: number, pitch: number, roll: number): Quaternion {
  out.setFromAxisAngle(AXIS_Z, yaw * DEG2RAD);
  out.multiply(_qa.setFromAxisAngle(AXIS_X, pitch * DEG2RAD));
  return out.multiply(_qa.setFromAxisAngle(AXIS_Y, roll * DEG2RAD));
}

/** A direction's sideways vector, the way both games pick it (not always square to it). */
function sideOf(direction: Vector3, out: Vector3): Vector3 {
  return out.set(-direction.y, direction.z, -direction.x);
}

const vectors = (count: number): Vector3[] => Array.from({ length: count }, () => new Vector3());

/** A bolt or one of its branches: points along a curve through control points, each with its own sideways offset. */
class LightningStrip {
  count = 0;
  /** Points to have (whole part). */
  birthRate = 0;
  targetSize = 0;
  sizeScale = 1;
  /** Bolt point a branch leaves from. */
  attach = 0;
  readonly start = new Vector3();
  readonly end = new Vector3();
  readonly endRotation = new Quaternion();
  readonly rotation = new Quaternion();
  /** Which way zigzags and bends go; none until set. */
  readonly side = new Vector3();
  /** Line and start at the last tick (the shape turns with them). */
  readonly line = new Vector3();
  readonly lineStart = new Vector3();
  zigzagTimer = OVERDUE;
  controlTimer = OVERDUE;
  /** PARTICLE_FLOATS per point: its place on the curve, age and sheet frame. */
  records = new Float32Array(0);
  /** xyz per point, added when drawn. */
  offsets = new Float32Array(0);
  /** Points whose sheet frame changed last tick start their age over. */
  stepped = new Uint8Array(0);
  /** Control points: the smooth curve, then the previous and present bent shapes. */
  base = vectors(2);
  baseTangents = vectors(2);
  from = vectors(2);
  fromTangents = vectors(2);
  to = vectors(2);
  toTangents = vectors(2);

  constructor(readonly branch: boolean) {}

  get lastControl(): number { return this.base.length - 1; }

  point(index: number, out: Vector3): Vector3 {
    const o = index * PARTICLE_FLOATS;
    return out.set(this.records[o], this.records[o + 1], this.records[o + 2]);
  }

  setPoint(index: number, p: Vector3): void {
    const o = index * PARTICLE_FLOATS;
    this.records[o] = p.x; this.records[o + 1] = p.y; this.records[o + 2] = p.z;
  }

  /** Where a point is drawn. */
  drawnPoint(index: number, out: Vector3): Vector3 {
    const o = index * 3;
    this.point(index, out);
    out.x += this.offsets[o]; out.y += this.offsets[o + 1]; out.z += this.offsets[o + 2];
    return out;
  }

  /** Remember the present line and start. */
  holdLine(): void {
    this.line.subVectors(this.end, this.start);
    this.lineStart.copy(this.start);
  }

  resizeControls(count: number): void {
    for (const list of [this.base, this.baseTangents, this.from, this.fromTangents, this.to, this.toTangents]) {
      while (list.length < count) list.push(new Vector3());
      list.length = count;
    }
  }

  /** Set point `index` from the shape `blend` of the way from the previous control points to the present ones. */
  private fitPoint(index: number, blend: number): void {
    const spans = this.lastControl;
    const along = this.count > 1 ? index * spans / (this.count - 1) : 0;
    const next = Math.min(spans, Math.max(1, Math.ceil(along - 1e-6)));
    const t = Math.min(1, along - (next - 1));
    const u = 1 - t;
    const p0 = _a.lerpVectors(this.from[next - 1], this.to[next - 1], blend);
    const p3 = _b.lerpVectors(this.from[next], this.to[next], blend);
    const o = index * PARTICLE_FLOATS;
    const near = u * u * u + 3 * t * u * u;
    const far = t * t * t + 3 * u * t * t;
    const leave = _c.lerpVectors(this.fromTangents[next - 1], this.toTangents[next - 1], blend).multiplyScalar(3 * t * u * u);
    leave.addScaledVector(p0, near).addScaledVector(p3, far);
    leave.addScaledVector(this.fromTangents[next], -3 * u * t * t * (1 - blend)).addScaledVector(this.toTangents[next], -3 * u * t * t * blend);
    this.records[o] = leave.x; this.records[o + 1] = leave.y; this.records[o + 2] = leave.z;
  }

  fit(first: number, last: number, blend: number): void {
    for (let i = first; i <= last; i++) this.fitPoint(i, blend);
  }
}

/**
 * Lightning, renderer free: birthRate points strung from the emitter to
 * `target` (its reference node). Each tick reports them as packed particle
 * records in order; a renderer joins neighbours up, PARTICLE_STRIP_START
 * marking where a branch begins.
 *
 * The points lie on a curve through control points, controlPTCount of them
 * to a metre, that are bent anew every controlPTDelay seconds. The shape
 * drawn is the previous one, sliding into the present one when
 * controlptsmoothing is on. Each point also has a zigzag offset, picked anew
 * every lightningDelay seconds and with every new shape. In between, the
 * bolt turns with its target. Up to `branchCount` branches leave the bolt at
 * each new shape. A first birthRate is replaced by lightningSubDiv points to
 * the metre. Without a target there are no points.
 */
export class OdysseyLightningEmitter extends OdysseyParticleEmitter {
  private readonly bolt = new LightningStrip(false);
  private readonly branches: LightningStrip[];
  private activeBranches = 0;
  private aimed = false;
  private sheetsLoop = false;

  constructor(node: OdysseyModelNodeEmitter, random: () => number = () => Math.random()) {
    super(node, random);
    this.branches = Array.from({ length: Math.max(0, node.branchCount || 0) }, () => {
      const branch = new LightningStrip(true);
      branch.controlTimer = this.controlPTDelay;
      branch.zigzagTimer = this.lightningDelay;
      return branch;
    });
  }

  static override supports(node: OdysseyModelNodeEmitter): boolean {
    return node.updateMode === 'Lightning';
  }

  override tick(delta: number, matrixWorld: Matrix4, env: EmitterEnvironment = {}): void {
    const dt = Math.fround(Math.min(delta > 0 ? delta : 1 / 30, EMITTER_MAX_DT));
    const { step, bolt, target } = this;
    step.previousPosition.copy(step.position);
    matrixWorld.decompose(step.position, step.rotation, _scale);
    step.delta = dt;
    if (this.objectPose.follow(env.object ?? matrixWorld)) this.readScale();
    this.sheetsLoop = !!env.sheetsLoop && !!this.node.loop;
    bolt.start.copy(step.position);
    bolt.rotation.copy(step.rotation);
    bolt.targetSize = this.targetSize;
    if (target) {
      target.decompose(bolt.end, bolt.endRotation, _scale);
      if (!this.aimed) this.aim();
    }
    bolt.birthRate = target ? this.birthRate : 0;
    this.advance(bolt, dt);
    this.report();
  }

  protected override requiredCapacity(): number {
    return 8;
  }

  /** The first tick with a target settles how many points and control points the bolt has. */
  private aim(): void {
    this.aimed = true;
    const { bolt } = this;
    bolt.holdLine();
    const distance = bolt.line.length();
    if (!this.disabled) this.birthRate = distance * this.lightningSubDiv + 2;
    bolt.base[0].copy(bolt.start);
    bolt.base[bolt.lastControl].copy(bolt.end);
    this.layCurve(bolt, this.controlCount(distance));
    sideOf(_a.copy(bolt.line).multiplyScalar(distance > 0 ? 1 / distance : 0), bolt.side);
  }

  private controlCount(distance: number): number {
    return Math.trunc(distance * this.controlPTCount + 0.5) + 2;
  }

  private advance(strip: LightningStrip, dt: number): void {
    strip.zigzagTimer += dt;
    this.resize(strip, Math.max(0, Math.trunc(strip.birthRate)));
    if (!strip.count) return;
    this.agePoints(strip, dt);
    strip.controlTimer += dt;
    let reshaped = false;
    if (strip.controlTimer > this.controlPTDelay) {
      strip.controlTimer = 0;
      strip.base[0].copy(strip.start);
      strip.base[strip.lastControl].copy(strip.end);
      this.bend(strip);
      if (!strip.branch && this.branches.length) this.fork();
      strip.zigzagTimer = this.lightningDelay + 0.01;
      reshaped = true;
    } else if (this.node.controlPTSmoothing && !strip.branch) {
      strip.fit(1, strip.count - 2, this.slide(strip));
    }
    if (strip.zigzagTimer <= this.lightningDelay) this.follow(strip);
    else this.zigzag(strip);
    if (strip.branch) return;
    for (let i = 0; i < this.activeBranches; i++) this.advance(this.branches[i], reshaped ? this.lightningDelay + 0.01 : dt);
  }

  /** How far the shape has slid from the previous control points to the present ones. */
  private slide(strip: LightningStrip): number {
    return this.controlPTDelay ? strip.controlTimer / this.controlPTDelay : 0;
  }

  private resize(strip: LightningStrip, count: number): void {
    const had = strip.count;
    if (had === count) return;
    strip.count = count;
    if (strip.records.length < count * PARTICLE_FLOATS) {
      const records = new Float32Array(count * PARTICLE_FLOATS); records.set(strip.records); strip.records = records;
      const offsets = new Float32Array(count * 3); offsets.set(strip.offsets); strip.offsets = offsets;
      const stepped = new Uint8Array(count); stepped.set(strip.stepped); strip.stepped = stepped;
    }
    for (let i = had; i < count; i++) {
      const o = i * PARTICLE_FLOATS;
      strip.records.fill(0, o, o + PARTICLE_FLOATS);
      strip.records[o + PARTICLE_STATE] = PARTICLE_ALIVE;
      strip.records[o + PARTICLE_FRAME] = this.birthFrame();
      strip.setPoint(i, strip.start);
    }
    if (had > 0 && count > 0) strip.fit(1, count - 1, 0);
  }

  /** Points never die; one whose sheet frame has just changed starts its age over. */
  private agePoints(strip: LightningStrip, dt: number): void {
    const { records, stepped } = strip;
    const values = this.motionValues();
    const flags = (this.sheetsLoop ? SIM_SHEET_LOOP : 0) | (this.node.flags?.isRandom ? SIM_FRAME_RANDOM : 0)
      | (this.node.nFlags & SHEET_ANY_FRAME ? SIM_FRAME_ANY : 0);
    for (let i = 0; i < strip.count; i++) {
      const o = i * PARTICLE_FLOATS;
      if (stepped[i]) { records[o + PARTICLE_AGE] = 0; records[o + PARTICLE_FRAME_CLOCK] = 0; }
      records[o + PARTICLE_AGE] += dt;
      stepped[i] = stepSheetFrame(records, o, values, flags, this.random) ? 1 : 0;
    }
  }

  /** Lay `count` control points on the smooth curve that leaves along the emitter's own Z and arrives by the target's. */
  private layCurve(strip: LightningStrip, count: number): void {
    const end = _b.copy(strip.base[strip.lastControl]);
    strip.resizeControls(count);
    const { base, baseTangents, lastControl } = strip;
    base[lastControl].copy(end);
    const length = this.tangentLength;
    const own = this.node.quaternion;
    const leave = _a.set(0, 0, 1);
    if (own) leave.applyQuaternion(own);
    leave.multiplyScalar(length);
    baseTangents[0].copy(leave);
    unit(baseTangents[lastControl].subVectors(strip.end, strip.start)).multiplyScalar(length);
    const p0 = base[0];
    const p3 = base[lastControl];
    const p1 = leave.add(p0);
    const p2 = _c.set(0, 0, 1).applyQuaternion(strip.endRotation).multiplyScalar(length).add(p3);
    for (let i = 1; i < lastControl; i++) {
      const t = i / lastControl;
      const u = 1 - t;
      base[i].set(0, 0, 0).addScaledVector(p0, u * u * u).addScaledVector(p1, 3 * t * u * u)
        .addScaledVector(p2, 3 * u * t * t).addScaledVector(p3, t * t * t);
      baseTangents[i].set(0, 0, 0).addScaledVector(p0, -3 * u * u).addScaledVector(p1, 3 * u * (1 - 3 * t))
        .addScaledVector(p2, 3 * t * (2 - 3 * t)).addScaledVector(p3, 3 * t * t);
      unit(baseTangents[i]).multiplyScalar(length);
    }
    for (let i = 0; i < count; i++) {
      strip.to[i].copy(base[i]);
      strip.toTangents[i].copy(baseTangents[i]);
    }
  }

  /** A new shape: the present control points become the previous ones, and the inner ones are bent off the curve anew. */
  private bend(strip: LightningStrip): void {
    const line = _a.subVectors(strip.end, strip.start);
    const count = this.controlCount(line.length());
    if (count !== strip.base.length) this.layCurve(strip, count);
    const { base, baseTangents, from, fromTangents, to, toTangents, lastControl } = strip;
    const radius = Math.trunc(this.controlPTRadius * 100);
    const spread = Math.trunc(this.tangentSpread * 100);
    for (let i = 0; i <= lastControl; i++) {
      from[i].copy(to[i]);
      fromTangents[i].copy(toTangents[i]);
      to[i].copy(base[i]);
      if (i === 0 || i === lastControl) {
        if (i === 0) toTangents[i].set(0, 0, 1).applyQuaternion(strip.rotation);
        else unit(toTangents[i].subVectors(strip.end, strip.start));
        toTangents[i].multiplyScalar(this.tangentLength);
        if (strip.branch) from[i].copy(to[i]);
        continue;
      }
      if (radius > 0) {
        const bent = _a.copy(strip.side).multiplyScalar(this.signedCents(radius));
        to[i].add(bent.applyQuaternion(yawPitchRoll(_q, 0, this.pick(360), 0)));
      }
      toTangents[i].copy(baseTangents[i]);
      if (spread > 0) {
        const yaw = this.signedCents(spread);
        toTangents[i].applyQuaternion(yawPitchRoll(_q, yaw, this.signedCents(spread), 0));
      }
    }
    strip.fit(1, strip.count - 1, 0);
  }

  /** Turn and move the shape with the line from the start to the target. */
  private follow(strip: LightningStrip): void {
    const line = _span.subVectors(strip.end, strip.start);
    const before = unit(_a.copy(strip.line));
    const now = unit(_b.copy(line));
    if (before.dot(now) <= -1) _q.set(1, 0, 0, 0);
    else _q.setFromUnitVectors(before, now);
    const turn = _q;
    const carry = (p: Vector3): Vector3 => p.sub(strip.lineStart).applyQuaternion(turn).add(strip.start);
    for (let i = 0; i < strip.count; i++) strip.setPoint(i, carry(strip.point(i, _c)));
    for (const p of strip.base) carry(p);
    for (const t of strip.baseTangents) t.applyQuaternion(turn);
    if (!strip.branch) {
      for (let i = 0; i < this.activeBranches; i++) {
        const branch = this.branches[i];
        this.attachBranch(branch);
        carry(branch.end);
      }
    }
    strip.holdLine();
  }

  /** New ends and new sideways offsets for every point in between. */
  private zigzag(strip: LightningStrip): void {
    const last = strip.count - 1;
    const start = _a.copy(strip.start);
    const spreads = !strip.branch && (this.size.x !== 0 || this.size.y !== 0);
    if (spreads) {
      _b.set((this.random() - 0.5) * this.size.x, (this.random() - 0.5) * this.size.y, 0).multiplyScalar(this.objectScale);
      start.add(_b.applyQuaternion(strip.rotation));
    }
    strip.setPoint(0, start);
    const end = _b.copy(strip.end);
    const reach = Math.trunc(strip.targetSize * 50);
    if (reach > 0) {
      end.x += this.signedCents(reach);
      end.y += this.signedCents(reach);
      end.z += this.signedCents(reach);
    }
    strip.setPoint(last, end);
    if (spreads || reach > 0) this.refit(strip, spreads);

    const line = _span.copy(strip.point(0, _a)).sub(strip.point(last, _b));
    if (line.lengthSq() === 0) return;
    strip.zigzagTimer = 0;
    const slip = line.length() / strip.count * 0.5 * this.lightningScale;
    const along = unit(_b.copy(line)).multiplyScalar(slip);
    const axis = unit(_c.subVectors(strip.end, strip.start));
    const side = _spin.copy(strip.side);
    const twist = Math.trunc(this.lightningZigZag);
    let angle = 0;
    for (let i = 1; i < last; i++) {
      if (twist !== 0) {
        const step = this.pick(Math.abs(twist));
        angle += this.random() < 0.5 ? step : 360 - step;
        side.applyQuaternion(_q.setFromAxisAngle(axis, angle * DEG2RAD));
      }
      const share = i / strip.count;
      const reachOut = 2 * (share > 0.5 ? 1 - share : share) * this.lightningRadius * this.pick(100) * 0.01;
      const slide = this.signedCents(100);
      const o = i * 3;
      strip.offsets[o] = side.x * reachOut + along.x * slide;
      strip.offsets[o + 1] = side.y * reachOut + along.y * slide;
      strip.offsets[o + 2] = side.z * reachOut + along.z * slide;
    }
    if (strip.branch) return;
    for (let i = 0; i < this.activeBranches; i++) {
      this.attachBranch(this.branches[i]);
      this.branches[i].holdLine();
    }
  }

  /** An end moved off its place: a straight bolt is bent anew to it, a longer one only bends its first or last piece. */
  private refit(strip: LightningStrip, atStart: boolean): void {
    const { count, lastControl } = strip;
    const control = atStart ? 0 : lastControl;
    strip.point(atStart ? 0 : count - 1, strip.base[control]);
    if (lastControl === 1) {
      this.bend(strip);
      return;
    }
    strip.to[control].copy(strip.base[control]);
    const blend = this.slide(strip);
    if (atStart) strip.fit(1, Math.min(count - 2, Math.floor((count - 1) / lastControl)), blend);
    else strip.fit(Math.trunc(count * (lastControl - 1) / lastControl) + 1, count - 2, blend);
  }

  private attachBranch(branch: LightningStrip): void {
    this.bolt.drawnPoint(branch.attach, branch.start);
    branch.to[0].copy(branch.start);
    branch.from[0].copy(branch.start);
  }

  /** A new set of branches: big ones run on to the bolt's target, small ones end in the open. */
  private fork(): void {
    const { bolt } = this;
    this.activeBranches = this.pick(this.branches.length + 1);
    for (let i = 0; i < this.activeBranches; i++) {
      const branch = this.branches[i];
      const scale = this.pick(80) * 0.01 + 0.1;
      branch.sizeScale = scale;
      branch.attach = Math.trunc(bolt.count * scale);
      bolt.point(branch.attach, branch.start);
      branch.base[0].copy(branch.start);
      const turn = this.pick(360);
      const leave = branch.baseTangents[0].copy(bolt.side).multiplyScalar(this.tangentLength);
      leave.applyQuaternion(yawPitchRoll(_q, -this.pick(45), 0, turn));
      if (scale <= 0.5) {
        const line = bolt.point(bolt.count - 1, _span).sub(bolt.point(0, _a));
        const length = (this.pick(75) * 0.01 + 0.25) * line.length() * 0.5;
        branch.end.copy(branch.start);
        branch.birthRate = 0;
        if (length > 0) {
          const out = _b.copy(bolt.side).multiplyScalar(length);
          branch.end.add(out.applyQuaternion(yawPitchRoll(_q, 0, this.pick(360), 0)));
          branch.end.addScaledVector(line, this.pick(25) * 0.01 + 0.25);
          branch.birthRate = this.pointsTo(branch);
          branch.baseTangents[1].copy(leave);
        }
        branch.targetSize = 0;
        branch.side.set(0, 0, -1);
      } else {
        branch.end.copy(bolt.end);
        branch.targetSize = bolt.targetSize;
        branch.birthRate = this.pointsTo(branch);
        branch.baseTangents[1].copy(bolt.baseTangents[bolt.lastControl]);
      }
      branch.base[1].copy(branch.end);
      branch.holdLine();
      branch.controlTimer = this.controlPTDelay;
    }
  }

  private pointsTo(strip: LightningStrip): number {
    return strip.start.distanceTo(strip.end) * this.lightningSubDiv + 2;
  }

  /** A whole number from 0 up to `count`, not including it. */
  private pick(count: number): number {
    return Math.floor(this.random() * count);
  }

  /** Every strip's points as particle records: placed, and as far through their life as they are along the strip. */
  private report(): void {
    const strips = [this.bolt, ...this.branches.slice(0, this.bolt.count ? this.activeBranches : 0)];
    const total = strips.reduce((sum, strip) => sum + strip.count, 0);
    this.ensureCapacity(total);
    if (this.writeData.length < total * PARTICLE_FLOATS) this.writeData = new Float32Array(total * PARTICLE_FLOATS);
    const data = this.writeData;
    const life = this.lifeExp > 0 ? this.lifeExp : 100;
    let o = 0;
    for (const strip of strips) {
      data.set(strip.records.subarray(0, strip.count * PARTICLE_FLOATS), o);
      for (let i = 0; i < strip.count; i++, o += PARTICLE_FLOATS) {
        const p = strip.drawnPoint(i, _a);
        data[o] = p.x; data[o + 1] = p.y; data[o + 2] = p.z;
        data[o + PARTICLE_AGE] = i / strip.count * life;
        data[o + PARTICLE_STRIP_START] = i === 0 ? 1 : 0;
        data[o + PARTICLE_STRIP_SCALE] = strip.sizeScale;
      }
    }
    this.liveCount = total;
    this.reportAll();
  }
}
