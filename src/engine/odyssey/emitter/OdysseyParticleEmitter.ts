import { Color, Matrix4, Quaternion, Vector3 } from "@math";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import type { OdysseyModelNodeEmitter } from "@engine/odyssey/OdysseyModelNodeEmitter";
import { HeldPose } from "@engine/odyssey/HeldPose";
import type { IAnimatedEmitter } from "@engine/odyssey/IAnimationTarget";

/** Floats per particle record (see PARTICLE_* offsets). */
export const PARTICLE_FLOATS = 16;
/** Record layout: position xyz + age, velocity xyz + max age, tail xyz + frame, inherit velocity xyz + state. */
export const PARTICLE_POSITION = 0;
export const PARTICLE_AGE = 3;
export const PARTICLE_VELOCITY = 4;
export const PARTICLE_MAX_AGE = 7;
export const PARTICLE_TAIL = 8;
export const PARTICLE_FRAME = 11;
export const PARTICLE_INHERIT = 12;
export const PARTICLE_STATE = 15;

/** Record state: free slot. */
export const PARTICLE_DEAD = 0;
export const PARTICLE_ALIVE = 1;
/** Born this tick: alive, but not moved until the next tick. */
export const PARTICLE_NEWBORN = 2;

/** Simulation steps are clamped to this (a long frame never launches particles across the map). */
export const EMITTER_MAX_DT = 0.1;
/** Area wind blows along world (1, 1, 0) at windLevel × 0.01 per second. */
export const EMITTER_WIND_DIRECTION = new Vector3(1, 1, 0);
const EMITTER_FADE_HEIGHT = 5;
const LINKED_MAX_SAMPLES = 512;

/** Sim flags (bit set the GPU step reads). */
export const SIM_INHERIT = 1;
export const SIM_INHERIT_PART = 2;
export const SIM_INHERIT_LOCAL = 4;
export const SIM_INHERIT_VEL = 8;
export const SIM_MOTION_BLUR = 16;
export const SIM_SINGLE = 32;
export const SIM_ROTATE_INHERIT = 64;
/** Point-to-point: attracted towards the target, killed inside the threshold. */
export const SIM_P2P_GRAVITY = 128;
/** Point-to-point: pulled onto a cubic Bezier from the emitter to the target over lifeExp. */
export const SIM_P2P_BEZIER = 256;
/** Bounce off the area walkmesh (floors and walls); slow particles come to rest on it. */
export const SIM_BOUNCE = 512;
/** Weather: live particles wrap in X/Y around the camera (WEATHER_WRAP_HALF either side). */
export const SIM_WEATHER = 1024;
/** Wind-affected standard motion: pushed by the frame's point-source gusts. */
export const SIM_POINT_WIND = 2048;
/** Half extent of the weather wrap box around the camera. */
export const WEATHER_WRAP_HALF = 5;
/** Particle state set by the simulation: resting on the walkmesh (ages, no longer moves). */
export const PARTICLE_RESTING = 3;

/** What a renderer needs from the scene to tick an emitter. */
export interface EmitterEnvironment {
  /** Camera world position (birth dead-space clamp). */
  cameraPosition?: Vector3;
  /** Area wind level (0..2). */
  windLevel?: number;
  /** Point-source gusts are blowing this frame (wind-affected particles feel them). */
  pointWind?: boolean;
  /** World Z of the emitter's model root (tall-emitter fade). */
  rootZ?: number;
  /** The area walkmesh is on the GPU; bouncing emitters collide with it. */
  collision?: boolean;
}

const _scale = new Vector3();
const _q = new Quaternion();
/** Last tick's rotation, undone. */
const _back = { x: 0, y: 0, z: 0, w: 1 };
const _qa = new Quaternion();
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _d = new Vector3();

/**
 * One MDL emitter's behaviour, renderer free: its parameters (driven by
 * animation controllers through IAnimatedEmitter), birth rules for the
 * fountain, explosion and single update modes, and the lifetime of every
 * particle slot. Particle motion is left to the renderer's simulation:
 * `tick` reports the records born this step (`writes`) and the emitter
 * pose change the simulation needs (`step`).
 *
 * Lifetimes are tracked in float32 exactly as a float32 simulation ages
 * them, so a slot this class sees as free is free in the simulation too.
 */
export class OdysseyParticleEmitter implements IAnimatedEmitter {
  readonly node: OdysseyModelNodeEmitter;
  readonly renderMode: string;
  readonly updateMode: string;

  colorStart = new Color(1, 1, 1);
  colorMid = new Color(1, 1, 1);
  colorEnd = new Color(1, 1, 1);
  opacity: number[] = [1, 1, 1];
  sizes: number[] = [0, 0, 0];
  sizesY: number[] = [0, 0, 0];
  size = new Vector3();
  frameStart = 0;
  frameEnd = 0;
  fps = 0;
  lifeExp = -1;
  angle = 0;
  drag = 0;
  blurLength = 0;
  birthRate = 0;
  birthRateRandom = 0;
  velocity = 0;
  randVelocity = 0;
  spread = 0;
  mass = 0;
  gravity = 0;
  threshold = 0;
  targetSize = 0;
  tangentSpread = 0;
  tangentLength = 0;
  /** 255 = two-key start → end curves. */
  percentStart = 255;
  percentMid = 0.5;
  percentEnd = 1;
  lightningZigZag = 0;
  lightningScale = 0;
  lightningDelay = 0;
  lightningRadius = 0;
  lightningSubDiv = 0;
  controlPTCount = 0;
  controlPTDelay = 0;
  controlPTRadius = 0;
  combineTime = 0;
  bounceCo = 0;
  /** Weather emitter (rain/snow FX): particles stay in a box around the camera. */
  weather = false;
  p2pBezier2 = 0;
  p2pBezier3 = 0;
  _detonate = 0;
  /** Point-to-point target (the reference node's world matrix); null when unwired. */
  target: Matrix4 | null = null;

  /** Slots the simulation must hold (grows with birthRate / lifeExp, never shrinks). */
  capacity = 0;
  /** One past the highest slot that may be alive (draw this many). */
  highWater = 0;
  /** Live particles. */
  liveCount = 0;
  /** Records to write this tick: slot indices and PARTICLE_FLOATS floats each. */
  readonly writeSlots: number[] = [];
  writeData = new Float32Array(0);
  /** This tick's step for the simulation. */
  readonly step = {
    delta: 0,
    flags: 0,
    position: new Vector3(),
    previousPosition: new Vector3(),
    /** Rotation from last tick's emitter orientation to this tick's. */
    deltaRotation: new Quaternion(),
    /** Emitter world orientation (billboard axes). */
    rotation: new Quaternion(),
    /** Wind displacement this step. */
    wind: new Vector3(),
    /** Motion-blur tail catch-up fraction. */
    blur: 0,
    /** Emitter-wide alpha (tall-emitter fade). */
    alpha: 1,
    /** Point-to-point end point (targetSize jitter applied). */
    p2pTarget: new Vector3(),
    /** Bezier control points: emitter + its Z × bezier2, target + its Z × bezier3. */
    p2pControl1: new Vector3(),
    p2pControl2: new Vector3(),
    /** Gravity kill radius, squared (0 = none). */
    p2pThresholdSq: 0,
    /** Seconds a Bezier particle takes to arrive. */
    p2pTransit: 1,
    /** Weather wrap centre (camera XY, SIM_WEATHER). */
    weatherCenter: new Vector3(),
  };

  private ages = new Float32Array(0);
  private maxAges = new Float32Array(0);
  private alive = new Uint8Array(0);
  private birthAccum = 0;
  private birthTimer = 0;
  private trailAccum = 0;
  private hasTrailPos = false;
  private readonly trailPos = new Vector3();
  private hasPose = false;
  private readonly pose = new HeldPose();
  private readonly axisValues = new Float64Array(9);
  private readonly axesOf = new Float64Array(4).fill(NaN);
  /** The emitter moved or turned (or first took its place) last tick. */
  private moved = true;
  private detonated = false;
  /** A detonation's gust not yet handed to the area wind. */
  private pendingBlast: { radius: number; length: number } | null = null;
  protected disabled = false;

  constructor(node: OdysseyModelNodeEmitter, protected readonly random: () => number = Math.random) {
    this.node = node;
    this.renderMode = node.renderMode;
    this.updateMode = node.updateMode;
    node.controllers?.forEach((controller) => {
      const frame = controller.data?.[0];
      if (frame) this.applyController(controller.type, frame);
    });
    if (!(this.sizes[0] > 0 || this.sizes[1] > 0 || this.sizes[2] > 0)) {
      // Missing size keys would make every quad invisible; chunks draw their model as authored.
      const chunk = (node.chunkResRef ?? '').trim();
      if (chunk && chunk.toLowerCase() !== 'null') { this.sizes[0] = 1; this.sizes[1] = 1; this.sizes[2] = 1; }
      else { this.sizes[0] = 0.04; this.sizes[1] = 0.04; this.sizes[2] = 0.02; }
    }
    this.birthTimer = this.birthRate > 0 ? 1 / this.birthRate : 1;
    this.ensureCapacity(this.requiredCapacity());
  }

  /** Emitter kinds this class simulates (not linked trails or lightning: see OdysseyRibbonEmitter). */
  static supports(node: OdysseyModelNodeEmitter): boolean {
    if (node.renderMode === 'Linked' || node.updateMode === 'Lightning') return false;
    return true;
  }

  /** Point-to-point emitters draw nothing until they have a target. */
  get drawable(): boolean {
    return !this.node.flags?.isP2P || !!this.target;
  }

  /** Texture grid columns and rows. */
  get gridX(): number { return this.node.gridX || 1; }
  get gridY(): number { return this.node.gridY || 1; }

  attributeChanged(_attr: string): void {
    // Parameters are read fresh every tick.
  }

  /** Its world X, Y and Z axes, end to end, for `step.rotation`. */
  axes(): Float64Array {
    const { x, y, z, w } = this.step.rotation, of = this.axesOf, out = this.axisValues;
    if (of[0] === x && of[1] === y && of[2] === z && of[3] === w) return out;
    of[0] = x; of[1] = y; of[2] = z; of[3] = w;
    for (let i = 0; i < 3; i++) {
      _a.set(i === 0 ? 1 : 0, i === 1 ? 1 : 0, i === 2 ? 1 : 0).applyQuaternion(this.step.rotation);
      out[i * 3] = _a.x; out[i * 3 + 1] = _a.y; out[i * 3 + 2] = _a.z;
    }
    return out;
  }

  /** Explosion emitters fire their burst on the next tick; restarts trails. */
  detonate(): void {
    this.detonated = true;
    const { blastRadius, blastLength } = this.node;
    if (blastRadius > 0 && blastLength > 0) this.pendingBlast = { radius: blastRadius, length: blastLength };
    this.birthAccum = 0;
    this.hasTrailPos = false;
    this.trailAccum = 0;
  }

  /**
   * The gust (radius, seconds) of a detonation since the last call, once:
   * renderers add it to the area wind at the emitter's position.
   */
  takeBlast(): { radius: number; length: number } | null {
    const blast = this.pendingBlast;
    this.pendingBlast = null;
    return blast;
  }

  /** Stop births (live particles finish their lives). */
  disable(): void {
    this.disabled = true;
    this.birthRate = 0;
    this.birthAccum = 0;
  }

  /**
   * Advance by `delta` seconds with the emitter at `matrixWorld`: age every
   * slot, then birth into free slots. Fills `writeSlots`/`writeData` and
   * `step` for the simulation.
   */
  tick(delta: number, matrixWorld: Matrix4, env: EmitterEnvironment = {}): void {
    const dt = Math.fround(Math.min(delta > 0 ? delta : 1 / 30, EMITTER_MAX_DT));
    const step = this.step;
    this.writeSlots.length = 0;
    const moved = this.pose.follow(matrixWorld);
    const { position, rotation } = this.pose;
    if (this.hasPose) {
      step.previousPosition.copy(step.position);
      // Standing still, the turn since last tick is last tick's over again.
      if (moved || this.moved) {
        const back = step.rotation;
        _back.x = -back.x; _back.y = -back.y; _back.z = -back.z; _back.w = back.w;
        step.deltaRotation.multiplyQuaternions(rotation, _back);
      }
    } else {
      step.previousPosition.copy(position);
      step.deltaRotation.identity();
    }
    if (moved || !this.hasPose) {
      step.position.copy(position);
      step.rotation.copy(rotation);
    }
    this.moved = moved || !this.hasPose;
    step.delta = dt;
    const flags = this.node.flags ?? ({} as OdysseyModelNodeEmitter['flags']);
    let simFlags = 0;
    if (this.hasPose) {
      if (flags.canInherit) {
        simFlags |= SIM_INHERIT;
        if (Math.abs(1 - Math.abs(step.deltaRotation.w)) > 1e-6) simFlags |= SIM_ROTATE_INHERIT;
      }
      if (flags.canInheritPart) simFlags |= SIM_INHERIT_PART;
      if (flags.canInheritLocal && !flags.canInherit) simFlags |= SIM_INHERIT_LOCAL;
    }
    if (flags.canInheritVelocity) simFlags |= SIM_INHERIT_VEL;
    if (this.renderMode === 'Motion_Blur' && this.blurLength > 0) {
      simFlags |= SIM_MOTION_BLUR;
      step.blur = Math.min(dt, this.blurLength) / this.blurLength;
    } else {
      step.blur = 0;
    }
    const single = this.updateMode === 'Single';
    if (single) simFlags |= SIM_SINGLE;
    simFlags |= this.stepP2P();
    // Only the standard motion collides; point-to-point particles never bounce.
    if (flags.canBounce && env.collision && !(simFlags & (SIM_P2P_GRAVITY | SIM_P2P_BEZIER))) simFlags |= SIM_BOUNCE;
    if (this.weather && env.cameraPosition && !(simFlags & (SIM_P2P_GRAVITY | SIM_P2P_BEZIER))) {
      simFlags |= SIM_WEATHER;
      step.weatherCenter.copy(env.cameraPosition);
    }
    if (flags.affectedByWind && env.pointWind && !(simFlags & (SIM_P2P_GRAVITY | SIM_P2P_BEZIER))) simFlags |= SIM_POINT_WIND;
    step.flags = simFlags;
    const wind = flags.affectedByWind ? (env.windLevel ?? 0) * 0.01 : 0;
    step.wind.copy(EMITTER_WIND_DIRECTION).multiplyScalar(wind > 1e-6 ? wind * dt : 0);
    step.alpha = this.fadeAlpha(env.rootZ);

    this.ensureCapacity(this.requiredCapacity());
    this.age(dt, single);

    this.birthTimer = Math.max(0, this.birthTimer - dt);
    if (single) this.birthSingle(dt, env);
    else this.birth(dt, env);
    if (this.birthTimer <= 0) this.birthTimer = this.birthRate > 0 ? 1 / this.birthRate : 1;
    this.detonated = false;
    this.hasPose = true;
  }

  /** Point-to-point motion for this step (none without a target). */
  private stepP2P(): number {
    const target = this.target;
    if (!this.node.flags?.isP2P || !target) return 0;
    const step = this.step;
    target.decompose(step.p2pTarget, _qa, _scale);
    if (!this.node.flags.isP2PSel) {
      step.p2pThresholdSq = this.threshold > 0 ? this.threshold * this.threshold : 0;
      return SIM_P2P_GRAVITY;
    }
    if (this.targetSize > 0) {
      const j = this.targetSize;
      step.p2pTarget.x += (this.random() - 0.5) * j;
      step.p2pTarget.y += (this.random() - 0.5) * j;
      step.p2pTarget.z += (this.random() - 0.5) * j;
    }
    step.p2pControl1.set(0, 0, 1).applyQuaternion(step.rotation).multiplyScalar(this.p2pBezier2 || 0).add(step.position);
    step.p2pControl2.set(0, 0, 1).applyQuaternion(_qa).multiplyScalar(this.p2pBezier3 || 0).add(step.p2pTarget);
    step.p2pTransit = this.lifeExp > 0 ? this.lifeExp : (this.combineTime > 0 ? this.combineTime : 1);
    return SIM_P2P_BEZIER;
  }

  /** Same rules as the simulation's ageing, in float32. */
  private age(dt: number, single: boolean): void {
    let high = 0;
    let live = 0;
    // Nothing lives past the high water mark.
    for (let i = 0, end = this.highWater; i < end; i++) {
      if (!this.alive[i]) continue;
      const maxAge = this.maxAges[i];
      let age = this.ages[i];
      if (single) {
        age = Math.fround(age + dt);
        if (maxAge > 0 && age > maxAge) age = 0;
      } else if (maxAge >= 0 && age >= maxAge) {
        this.alive[i] = 0;
        this.ages[i] = 0;
        continue;
      } else {
        age = Math.fround(age + dt);
        if (maxAge > 0 && age > maxAge) age = maxAge;
      }
      this.ages[i] = age;
      live++;
      high = i + 1;
    }
    this.liveCount = live;
    this.highWater = high;
  }

  private birth(dt: number, env: EmitterEnvironment): void {
    let quota = 0;
    if (this.updateMode === 'Explosion') {
      quota = this.detonated ? Math.floor(this.birthRate) || 0 : 0;
    } else if (this.node.spaceType === 1) {
      quota = this.trailQuota();
    } else {
      quota = this.fountainQuota(dt);
    }
    if (this.disabled || quota <= 0) return;
    for (let i = 0; i < this.capacity && quota > 0; i++) {
      if (this.alive[i]) continue;
      this.spawn(i, dt, env);
      quota--;
    }
    // The simulation kills gravity point-to-point particles at the target
    // without telling us; when they live forever, recycle the oldest slots.
    if (quota > 0 && this.lifeExp < 0 && (this.step.flags & SIM_P2P_GRAVITY)) {
      while (quota-- > 0) {
        let oldest = -1;
        for (let i = 0; i < this.capacity; i++) {
          if (this.alive[i] && this.ages[i] > 0 && (oldest < 0 || this.ages[i] > this.ages[oldest])) oldest = i;
        }
        if (oldest < 0) break;
        this.liveCount--;
        this.spawn(oldest, dt, env);
      }
    }
  }

  /** One particle, re-born when it is missing; none while birthRate is 0. */
  private birthSingle(dt: number, env: EmitterEnvironment): void {
    if (Math.floor(this.birthRate) === 0) {
      for (let i = 0; i < this.capacity; i++) {
        if (!this.alive[i]) continue;
        this.alive[i] = 0;
        this.ages[i] = 0;
        this.writeDead(i);
      }
      this.liveCount = 0;
      this.highWater = 0;
      return;
    }
    if (this.liveCount === 0) this.spawn(0, dt, env);
  }

  /** Fountain births: after each 1/birthRate seconds, a jittered batch. */
  private fountainQuota(dt: number): number {
    if (this.birthRate <= 0) { this.birthAccum = 0; return 0; }
    this.birthAccum += dt;
    if (this.birthAccum < 1 / this.birthRate) return 0;
    let rate = this.birthRate;
    const jitterRange = Math.floor(Math.abs(this.birthRateRandom) + 1e-6);
    if (jitterRange > 0) {
      const jitter = Math.floor(this.random() * jitterRange);
      rate = this.random() < 0.5 ? rate - jitter : rate + jitter;
      if (rate < 0) rate = 0;
    }
    if (rate <= 0) { this.birthAccum = 0; return 0; }
    let count = Math.floor(rate * this.birthAccum) % (Math.floor(rate) + 1);
    if (count < 1) count = 1;
    this.birthAccum = 0;
    return count;
  }

  /** Trail births: birthRate particles per world unit the emitter travels. */
  private trailQuota(): number {
    const pos = this.step.position;
    let count = 0;
    if (this.hasTrailPos) {
      this.trailAccum += pos.distanceTo(this.trailPos);
      const rate = this.birthRate;
      count = rate > 0 ? Math.floor(this.trailAccum * rate) : 0;
      if (count > 0) this.trailAccum -= count / rate;
    }
    this.trailPos.copy(pos);
    this.hasTrailPos = true;
    if (count === 0 && this.birthRate > 0 && this.birthTimer <= 0) count = 1;
    return count;
  }

  /** Initialise a particle: random spot on the birth plane, spread direction, speed along it. */
  private spawn(slot: number, dt: number, env: EmitterEnvironment): void {
    const step = this.step;
    // Birth position: emitter origin plus a random offset on its local X/Y.
    const ox = this.random() * this.size.x - this.size.x * 0.5;
    const oy = this.random() * this.size.y - this.size.y * 0.5;
    const birth = _a.set(1, 0, 0).applyQuaternion(step.rotation).multiplyScalar(ox)
      .add(_b.set(0, 1, 0).applyQuaternion(step.rotation).multiplyScalar(oy))
      .add(step.position);
    // Direction: tilt about the emitter's X by up to spread/2, then twist about its Z.
    const dir = _qa.copy(step.rotation);
    if (this.spread !== 0) this.randomDirection(dir, birth, env.cameraPosition);
    const speed = this.velocity + this.velocityJitter();
    const vel = _c.set(0, 0, 1).applyQuaternion(dir).multiplyScalar(speed);

    const record = this.reserveWrite(slot);
    const d = this.writeData;
    d[record + PARTICLE_POSITION] = birth.x; d[record + PARTICLE_POSITION + 1] = birth.y; d[record + PARTICLE_POSITION + 2] = birth.z;
    d[record + PARTICLE_AGE] = 0;
    d[record + PARTICLE_VELOCITY] = vel.x; d[record + PARTICLE_VELOCITY + 1] = vel.y; d[record + PARTICLE_VELOCITY + 2] = vel.z;
    d[record + PARTICLE_MAX_AGE] = this.lifeExp;
    d[record + PARTICLE_TAIL] = birth.x; d[record + PARTICLE_TAIL + 1] = birth.y; d[record + PARTICLE_TAIL + 2] = birth.z;
    d[record + PARTICLE_FRAME] = this.birthFrame(slot);
    this.inheritVelocity(birth, dt, _d);
    d[record + PARTICLE_INHERIT] = _d.x; d[record + PARTICLE_INHERIT + 1] = _d.y; d[record + PARTICLE_INHERIT + 2] = _d.z;
    d[record + PARTICLE_STATE] = PARTICLE_NEWBORN;

    this.alive[slot] = 1;
    this.ages[slot] = 0;
    this.maxAges[slot] = Math.fround(this.lifeExp);
    this.liveCount++;
    if (slot + 1 > this.highWater) this.highWater = slot + 1;
  }

  private writeDead(slot: number): void {
    const record = this.reserveWrite(slot);
    this.writeData.fill(0, record, record + PARTICLE_FLOATS);
  }

  private reserveWrite(slot: number): number {
    const index = this.writeSlots.length;
    this.writeSlots.push(slot);
    const need = (index + 1) * PARTICLE_FLOATS;
    if (this.writeData.length < need) {
      const next = new Float32Array(Math.max(need, this.writeData.length * 2, PARTICLE_FLOATS * 8));
      next.set(this.writeData);
      this.writeData = next;
    }
    return index * PARTICLE_FLOATS;
  }

  /** Random-playback emitters start each particle on a random frame of the range. */
  private birthFrame(slot: number): number {
    if (!this.node.flags?.isRandom) return slot;
    const start = Math.trunc(this.frameStart);
    const end = Math.trunc(this.frameEnd);
    const range = Math.abs(end - start + 1);
    return range > 0 ? start + Math.floor(this.random() * range) : start;
  }

  /** Signed random speed in hundredths, up to randVelocity. */
  private velocityJitter(): number {
    if (!(this.randVelocity > 0.01)) return 0;
    const cents = Math.trunc(this.randVelocity * 100);
    if (cents <= 0) return 0;
    let j = Math.floor(this.random() * cents);
    if (this.random() < 0.5) j = -j;
    return j * 0.01;
  }

  /** Tilt about the emitter X by [0, spread/2], twist about its Z by [0, 2π), keep clear of the dead zone facing the camera. */
  private randomDirection(out: Quaternion, birth: Vector3, camera?: Vector3): void {
    const emitterX = _b.set(1, 0, 0).applyQuaternion(out);
    const emitterZ = _d.set(0, 0, 1).applyQuaternion(out);
    const tiltDiv = Math.max(1, 1 - Math.trunc(this.spread * 0.5 * -100));
    const tilt = Math.floor(this.random() * tiltDiv) * 0.01;
    out.premultiply(_q.setFromAxisAngle(emitterX, tilt));
    const twist = Math.floor(this.random() * 628) * 0.01;
    out.premultiply(_q.setFromAxisAngle(emitterZ, twist));
    if (this.node.deadSpace !== 0 && camera) this.clampDeadSpace(out, birth, camera);
  }

  /** Rotate the direction until its Y axis is at least deadSpace away from the view ray. */
  private clampDeadSpace(quat: Quaternion, birth: Vector3, camera: Vector3): void {
    const deadSpace = this.node.deadSpace;
    const threshold = Math.cos(Math.PI * 0.5 - deadSpace);
    const camDir = _b.subVectors(birth, camera);
    const len = camDir.length();
    if (len < 1e-8) return;
    camDir.multiplyScalar(1 / len);
    const ydir = _d;
    const axis = new Vector3();
    let dot = ydir.set(0, 1, 0).applyQuaternion(quat).dot(camDir);
    for (let guard = 0; guard < 16; guard++) {
      if (threshold <= Math.abs(dot)) break;
      const angle = dot >= 0 ? (dot - Math.PI * 0.5) + deadSpace : (deadSpace + Math.PI * 0.5) - dot;
      ydir.set(0, 1, 0).applyQuaternion(quat);
      axis.copy(camDir).cross(ydir);
      if (axis.lengthSq() < 1e-12) break;
      axis.normalize();
      quat.premultiply(_q.setFromAxisAngle(axis, angle));
      dot = Math.abs(ydir.set(0, 1, 0).applyQuaternion(quat).dot(camDir));
    }
  }

  /** Inherited velocity at birth: the emitter's linear velocity plus its swing at the birth point. */
  private inheritVelocity(birth: Vector3, dt: number, out: Vector3): void {
    const step = this.step;
    if (!this.node.flags?.canInheritVelocity || !this.hasPose) { out.set(0, 0, 0); return; }
    const invDt = dt > 0 ? 1 / dt : 0.01;
    out.subVectors(step.position, step.previousPosition).multiplyScalar(invDt);
    const currZ = _b.set(0, 0, 1).applyQuaternion(step.rotation);
    const prevRotation = _qa.copy(step.deltaRotation).invert().multiply(step.rotation);
    const prevZ = _c.set(0, 0, 1).applyQuaternion(prevRotation);
    const dist = step.position.distanceTo(birth);
    out.addScaledVector(currZ.sub(prevZ), dist * invDt);
  }

  /** Emitters high above their model fade by their dead-space value. */
  protected fadeAlpha(rootZ: number | undefined): number {
    const dead = this.node.deadSpace;
    if (!dead || rootZ === undefined) return 1;
    return this.step.position.z - rootZ > EMITTER_FADE_HEIGHT ? dead : 1;
  }

  protected requiredCapacity(): number {
    const life = Math.max(1, Math.ceil(this.lifeExp >= 0 ? this.lifeExp : 1));
    const rate = Math.max(1, Math.ceil(this.birthRate || 1));
    if (this.updateMode === 'Single') return 1;
    return Math.min(LINKED_MAX_SAMPLES * 16, Math.max(8, life * rate * 2));
  }

  private ensureCapacity(capacity: number): void {
    if (capacity <= this.capacity) return;
    const grow = <T extends Float32Array | Uint8Array>(old: T, make: (n: number) => T): T => { const next = make(capacity); next.set(old); return next; };
    this.ages = grow(this.ages, (n) => new Float32Array(n));
    this.maxAges = grow(this.maxAges, (n) => new Float32Array(n));
    this.alive = grow(this.alive, (n) => new Uint8Array(n));
    this.capacity = capacity;
  }

  private applyController(type: number, frame: { value?: number; x?: number; y?: number; z?: number }): void {
    const v = frame.value ?? 0;
    switch (type) {
      case OdysseyModelControllerType.ColorStart: this.colorStart.setRGB(frame.x ?? 1, frame.y ?? 1, frame.z ?? 1); break;
      case OdysseyModelControllerType.ColorMid: this.colorMid.setRGB(frame.x ?? 1, frame.y ?? 1, frame.z ?? 1); break;
      case OdysseyModelControllerType.ColorEnd: this.colorEnd.setRGB(frame.x ?? 1, frame.y ?? 1, frame.z ?? 1); break;
      case OdysseyModelControllerType.XSize: this.size.x = v * 0.01; break;
      case OdysseyModelControllerType.YSize: this.size.y = v * 0.01; break;
      case OdysseyModelControllerType.Spread: this.spread = v; break;
      case OdysseyModelControllerType.LifeExp: this.lifeExp = v >= 0 ? v : -1; break;
      case OdysseyModelControllerType.BirthRate: this.birthRate = v; break;
      case OdysseyModelControllerType.Drag: this.drag = v; break;
      case OdysseyModelControllerType.Threshold: this.threshold = v; break;
      case OdysseyModelControllerType.Gravity: this.gravity = v; break;
      case OdysseyModelControllerType.Mass: this.mass = v; break;
      case OdysseyModelControllerType.Velocity: this.velocity = v; break;
      case OdysseyModelControllerType.RandomVelocity: this.randVelocity = v; break;
      case OdysseyModelControllerType.SizeStart: this.sizes[0] = v; break;
      case OdysseyModelControllerType.SizeMid: this.sizes[1] = v; break;
      case OdysseyModelControllerType.SizeEnd: this.sizes[2] = v; break;
      case OdysseyModelControllerType.SizeStart_Y: this.sizesY[0] = v; break;
      case OdysseyModelControllerType.SizeMid_Y: this.sizesY[1] = v; break;
      case OdysseyModelControllerType.SizeEnd_Y: this.sizesY[2] = v; break;
      case OdysseyModelControllerType.AlphaStart: this.opacity[0] = v; break;
      case OdysseyModelControllerType.AlphaMid: this.opacity[1] = v; break;
      case OdysseyModelControllerType.AlphaEnd: this.opacity[2] = v; break;
      case OdysseyModelControllerType.ParticleRot: this.angle = v; break;
      case OdysseyModelControllerType.Detonate: this._detonate = v; break;
      case OdysseyModelControllerType.FPS: this.fps = v; break;
      case OdysseyModelControllerType.FrameStart: this.frameStart = v; break;
      case OdysseyModelControllerType.FrameEnd: this.frameEnd = v; break;
      case OdysseyModelControllerType.BlurLength: this.blurLength = v; break;
      case OdysseyModelControllerType.Bounce_Co: this.bounceCo = v; break;
      case OdysseyModelControllerType.CombineTime: this.combineTime = v; break;
      case OdysseyModelControllerType.RandomBirthRate: this.birthRateRandom = v; break;
      case OdysseyModelControllerType.PercentStart: this.percentStart = v; break;
      case OdysseyModelControllerType.PercentMid: this.percentMid = v; break;
      case OdysseyModelControllerType.PercentEnd: this.percentEnd = v; break;
      case OdysseyModelControllerType.TargetSize: this.targetSize = v; break;
      case OdysseyModelControllerType.LightningZigZag: this.lightningZigZag = v; break;
      case OdysseyModelControllerType.LightningDelay: this.lightningDelay = v; break;
      case OdysseyModelControllerType.LightningRadius: this.lightningRadius = v; break;
      case OdysseyModelControllerType.LightningSubDiv: this.lightningSubDiv = v; break;
      case OdysseyModelControllerType.LightningScale: this.lightningScale = v; break;
      case OdysseyModelControllerType.P2P_Bezier2: this.p2pBezier2 = v; break;
      case OdysseyModelControllerType.P2P_Bezier3: this.p2pBezier3 = v; break;
      case OdysseyModelControllerType.ControlPTCount: this.controlPTCount = v; break;
      case OdysseyModelControllerType.ControlPTRadius: this.controlPTRadius = v; break;
      case OdysseyModelControllerType.ControlPTDelay: this.controlPTDelay = v; break;
      case OdysseyModelControllerType.TangentSpread: this.tangentSpread = v; break;
      case OdysseyModelControllerType.TangentLength: this.tangentLength = v; break;
    }
  }
}
