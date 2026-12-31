import { Color, Matrix4, Quaternion, Vector3 } from "@math";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import type { OdysseyModelNodeEmitter } from "@engine/odyssey/OdysseyModelNodeEmitter";
import { HeldPose } from "@engine/odyssey/HeldPose";
import type { IAnimatedEmitter } from "@engine/odyssey/IAnimationTarget";
import {
  PARTICLE_AGE, PARTICLE_ALIVE, PARTICLE_FLOATS, PARTICLE_FRAME, PARTICLE_FRAME_CLOCK, PARTICLE_INHERIT, PARTICLE_NEWBORN,
  PARTICLE_POSITION, PARTICLE_ROTATION, PARTICLE_SERIAL, PARTICLE_SPIN, PARTICLE_STATE, PARTICLE_TAIL, PARTICLE_VELOCITY,
  SIM_BOUNCE, SIM_FRAME_ANY, SIM_FRAME_RANDOM, SIM_INHERIT, SIM_INHERIT_LOCAL, SIM_INHERIT_PART, SIM_INHERIT_VEL, SIM_LOOP,
  SIM_MOTION_BLUR, SIM_ROTATE_INHERIT, SIM_SHEET_LOOP, SIM_SINGLE, SIM_WEATHER, SIM_WIND,
  moveParticles, roundEven, type EmitterMotionValues, type EmitterPull, type SegmentTrace, type WindSample,
} from "@engine/odyssey/emitter/emitterMotion";

export * from "@engine/odyssey/emitter/emitterMotion";

/** Simulation steps are clamped to this (a long frame never launches particles across the map). */
export const EMITTER_MAX_DT = 0.1;
/** Steps, and seconds per step, an emitter runs before its scene is first drawn. */
export const EMITTER_WARM_STEPS = 100;
export const EMITTER_WARM_DELTA = 0.1;
/** Slots an emitter starts with at most; it grows past this when they are all taken. */
const MAX_FIRST_CAPACITY = 8192;
/** Emitter flag: each sheet step picks any frame. */
const SHEET_ANY_FRAME = 0x1000;

/** What a renderer needs from the scene to tick an emitter. */
export interface EmitterEnvironment {
  /** Camera world position (birth dead-space clamp). */
  cameraPosition?: Vector3;
  /** The area's wind and gusts while any blow (wind-affected particles drift with them). */
  wind?: WindSample | null;
  /** World matrix of the model the emitter belongs to; the emitter's own when missing. */
  object?: Matrix4;
  /** The area walkmesh is on the GPU; bouncing emitters collide with it. */
  collision?: boolean;
  /** Traces a step against that walkmesh for particles moved here. */
  trace?: SegmentTrace;
  /** Looping emitters play their ordered sheets over (TSL). */
  sheetsLoop?: boolean;
}

const _scale = new Vector3();
const _q = new Quaternion();
const _qa = new Quaternion();
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _d = new Vector3();
/** A rotation, undone. */
const _back = { x: 0, y: 0, z: 0, w: 1 };
const _dir = new Quaternion();
const _trailDir = new Vector3();

/** The turn that takes `from` to `to`. */
function turnSince(from: Quaternion, to: Quaternion, out: Quaternion): void {
  _back.x = -from.x; _back.y = -from.y; _back.z = -from.z; _back.w = from.w;
  out.multiplyQuaternions(to, _back);
}

/**
 * One MDL emitter's behaviour, renderer free: its parameters (driven by
 * animation controllers through IAnimatedEmitter), birth rules for the
 * fountain, explosion and single update modes, and the lifetime of every
 * particle slot. Standard motion is left to the renderer's simulation:
 * `tick` reports the records born this step (`writeSlots`) and the emitter
 * pose change the simulation needs (`step`). Point-to-point, linked and
 * lightning emitters move their particles here instead (`selfMoved`): their
 * records stay packed in order and every one is reported each tick.
 *
 * Particles die in the order they were born, so the live ones always fill a
 * run of slots from `first` on, oldest first, carrying on at slot 0 past the
 * last one: a renderer that draws them in that order (or its reverse) layers
 * them by age.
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

  /** Slots the simulation must hold (never shrinks). */
  capacity = 0;
  /** Slot of the oldest live particle. */
  first = 0;
  /** Live particles. */
  liveCount = 0;
  /** Scale of the owning object: its particles and birth area grow with it. */
  objectScale = 1;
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
    /** The wind this step, for a wind-affected emitter. */
    wind: null as WindSample | null,
    /** Motion-blur tail catch-up fraction. */
    blur: 0,
    /** Distance the emitter moved this step. */
    partDelta: new Vector3(),
    /** Distance and turn of the owning object this step. */
    objectDelta: new Vector3(),
    objectPosition: new Vector3(),
    previousObjectPosition: new Vector3(),
    objectDeltaRotation: new Quaternion(),
    /** Weather wrap centre (camera XY, SIM_WEATHER). */
    weatherCenter: new Vector3(),
  };

  /** Particles move here, not in the renderer's simulation. */
  readonly selfMoved: boolean;
  private readonly pull: EmitterPull = {
    curved: false, target: new Vector3(), gravity: 0, drag: 0, threshold: 0, combineTime: 0, control1: new Vector3(), control2: new Vector3(),
  };
  private readonly motion: EmitterMotionValues = { life: -1, mass: 0, spin: 0, bounceCo: 0, restLift: 0, fps: 0, frameStart: 0, frameEnd: 0 };
  /** Warming up: standard motion runs here too. */
  /** Counts births, to tell one packed record from another. */
  private serial = 0;
  private warming = false;
  private ages = new Float32Array(0);
  /** `first` when the store last grew: growing puts the oldest particle back in slot 0. */
  private turned = 0;
  private birthTimer = 0;
  /** Travel a trail emitter has not yet turned into particles. */
  private readonly trailRest = new Vector3();
  private readonly objectRotation = new Quaternion();
  private readonly pose = new HeldPose();
  protected readonly objectPose = new HeldPose();
  /** Whether the emitter, and its object, moved or turned (or first took their place) last tick. */
  private moved = true;
  private objectMoved = true;
  private readonly axisValues = new Float64Array(9);
  private readonly axesOf = new Float64Array(4).fill(NaN);
  private hasPose = false;
  private detonated = false;
  private burstLastTick = false;
  /** A detonation's gust not yet handed to the area wind. */
  private pendingBlast: { radius: number; length: number } | null = null;
  protected disabled = false;

  // Asked for each time, not kept: chance can be swapped for a while (SteadySteps).
  constructor(node: OdysseyModelNodeEmitter, protected readonly random: () => number = () => Math.random()) {
    this.node = node;
    this.renderMode = node.renderMode;
    this.updateMode = node.updateMode;
    node.controllers?.forEach((controller) => {
      const frame = controller.data?.[0];
      if (frame) this.applyController(controller.type, frame);
    });
    this.selfMoved = !!node.flags?.isP2P || node.renderMode === 'Linked' || node.updateMode === 'Lightning' || this.hasChunk;
    this.ensureCapacity(this.requiredCapacity());
  }

  /** Emitter kinds this class simulates (not lightning: see OdysseyLightningEmitter). */
  static supports(node: OdysseyModelNodeEmitter): boolean {
    return node.updateMode !== 'Lightning';
  }

  /** Particles draw a model instead of a quad. */
  get hasChunk(): boolean {
    const chunk = (this.node.chunkResRef ?? '').trim();
    return !!chunk && chunk.toLowerCase() !== 'null';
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

  /** Explosion emitters fire their burst on the next tick. */
  detonate(): void {
    this.detonated = true;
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
    step.delta = dt;
    const flags = this.node.flags ?? ({} as OdysseyModelNodeEmitter['flags']);
    this.trackPose(matrixWorld, env.object ?? matrixWorld);
    let simFlags = 0;
    if (this.hasPose) {
      if (flags.canInherit) {
        simFlags |= SIM_INHERIT;
        if (Math.abs(1 - Math.abs(step.deltaRotation.w)) > 1e-6) simFlags |= SIM_ROTATE_INHERIT;
      } else if (flags.canInheritLocal) {
        simFlags |= SIM_INHERIT_LOCAL;
      }
      if (flags.canInheritPart) simFlags |= SIM_INHERIT_PART;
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
    if (this.node.loop) simFlags |= env.sheetsLoop ? SIM_LOOP | SIM_SHEET_LOOP : SIM_LOOP;
    if (flags.isRandom) simFlags |= SIM_FRAME_RANDOM;
    if (this.node.nFlags & SHEET_ANY_FRAME) simFlags |= SIM_FRAME_ANY;
    if (flags.canBounce && env.collision) simFlags |= SIM_BOUNCE;
    if (this.weather && env.cameraPosition && !flags.isP2P) {
      simFlags |= SIM_WEATHER;
      step.weatherCenter.copy(env.cameraPosition);
    }
    step.wind = flags.affectedByWind ? env.wind ?? null : null;
    if (step.wind) simFlags |= SIM_WIND;
    step.flags = simFlags;

    if (this.selfMoved || this.warming) this.moveHere(dt, single, env);
    else this.age(dt, single);

    if (single) this.birthSingle(dt, env);
    else this.birth(dt, env);
    if (this.selfMoved) this.reportAll();
    this.hasPose = true;
  }

  /**
   * Run the emitter for the ten seconds that pass before its scene is first
   * drawn, so smoke and flames are already full in the first picture. Every
   * live record is then reported in `writeSlots`, ready to be simulated.
   */
  warmUp(matrixWorld: Matrix4, env: EmitterEnvironment = {}): void {
    this.warming = true;
    for (let i = 0; i < EMITTER_WARM_STEPS; i++) {
      this.tick(EMITTER_WARM_DELTA, matrixWorld, env);
      this.step.previousPosition.copy(this.step.position);
    }
    this.warming = false;
    this.takeBlast();
    for (let i = 0; i < this.liveCount; i++) {
      const state = i * PARTICLE_FLOATS + PARTICLE_STATE;
      if (this.writeData[state] === PARTICLE_NEWBORN) this.writeData[state] = PARTICLE_ALIVE;
    }
    this.reportAll();
  }

  /**
   * The slot that became slot 0 when `capacity` last grew, once: a renderer
   * moves the slots before it to the end of the old ones.
   */
  takeTurn(): number {
    const { turned } = this;
    this.turned = 0;
    return turned;
  }

  /** Take the owning object's scale from its pose. */
  protected readScale(): void {
    const { x, y, z } = this.objectPose.scale;
    // Rounded: a turning object's scale is off by a hair each time.
    this.objectScale = Math.round(Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) * 1e4) / 1e4;
  }

  /** The emitter's and its object's movement since the last tick. */
  private trackPose(matrixWorld: Matrix4, object: Matrix4): void {
    const step = this.step, had = this.hasPose;
    const moved = this.pose.follow(matrixWorld), objectMoved = this.objectPose.follow(object);
    const { position, rotation } = this.pose, { position: objectPosition, rotation: objectRotation } = this.objectPose;
    if (had) {
      step.previousPosition.copy(step.position);
      step.previousObjectPosition.copy(step.objectPosition);
      // Standing still, the turn since last tick is last tick's over again.
      if (moved || this.moved) turnSince(step.rotation, rotation, step.deltaRotation);
      if (objectMoved || this.objectMoved) turnSince(this.objectRotation, objectRotation, step.objectDeltaRotation);
    } else {
      step.previousPosition.copy(position);
      step.deltaRotation.identity();
      step.previousObjectPosition.copy(objectPosition);
      step.objectDeltaRotation.identity();
    }
    if (moved || !had) {
      step.position.copy(position);
      step.rotation.copy(rotation);
    }
    if (objectMoved || !had) {
      step.objectPosition.copy(objectPosition);
      this.objectRotation.copy(objectRotation);
      this.readScale();
    }
    this.moved = moved || !had;
    this.objectMoved = objectMoved || !had;
    step.partDelta.subVectors(step.position, step.previousPosition);
    step.objectDelta.subVectors(step.objectPosition, step.previousObjectPosition);
    // Emitters tied to their object only count movement of their own.
    if (this.node.flags?.canInheritLocal) step.previousPosition.add(step.objectDelta);
  }

  /** Point-to-point motion for this step (none without a target). */
  private aimPull(): EmitterPull | null {
    const target = this.target;
    if (!target) return null;
    const { pull, step } = this;
    target.decompose(pull.target, _qa, _scale);
    const jitter = Math.trunc(this.targetSize * 50);
    if (jitter > 0) {
      pull.target.x += this.signedCents(jitter);
      pull.target.y += this.signedCents(jitter);
      pull.target.z += this.signedCents(jitter);
    }
    pull.curved = !!this.node.flags?.isP2PSel;
    pull.gravity = this.gravity;
    pull.drag = this.drag;
    pull.threshold = this.threshold;
    pull.combineTime = this.combineTime;
    pull.control1.set(0, 0, 1).applyQuaternion(step.rotation).multiplyScalar(this.p2pBezier2 || 0).add(step.position);
    pull.control2.set(0, 0, 1).applyQuaternion(_qa).multiplyScalar(this.p2pBezier3 || 0).add(pull.target);
    return pull;
  }

  /** A random share of `range` hundredths, either way. */
  protected signedCents(range: number): number {
    const j = Math.floor(this.random() * range);
    return (this.random() < 0.5 ? -j : j) * 0.01;
  }

  /** The emitter's present values for the motion step. */
  motionValues(): EmitterMotionValues {
    const m = this.motion;
    m.life = this.lifeExp;
    m.mass = this.mass;
    m.spin = this.angle;
    m.bounceCo = this.bounceCo;
    m.restLift = this.hasChunk ? this.sizes[0] : 0;
    m.fps = this.fps;
    m.frameStart = this.frameStart;
    m.frameEnd = this.frameEnd;
    return m;
  }

  /** Age and move the packed records, dropping those past their life. */
  private moveHere(dt: number, single: boolean, env: EmitterEnvironment): void {
    const d = this.writeData;
    const life = Math.fround(this.lifeExp);
    let live = 0;
    for (let i = 0; i < this.liveCount; i++) {
      const from = i * PARTICLE_FLOATS;
      const age = this.agedBy(d[from + PARTICLE_AGE], dt, life, single);
      if (age === null) continue;
      const to = live * PARTICLE_FLOATS;
      if (to !== from) d.copyWithin(to, from, from + PARTICLE_FLOATS);
      d[to + PARTICLE_AGE] = age;
      if (d[to + PARTICLE_STATE] === PARTICLE_NEWBORN) d[to + PARTICLE_STATE] = PARTICLE_ALIVE;
      this.ages[live] = age;
      live++;
    }
    this.liveCount = live;
    const p2p = !!this.node.flags?.isP2P;
    const pull = p2p ? this.aimPull() : null;
    // A point-to-point emitter with nothing to aim at leaves its particles where they are.
    if (p2p && !pull) return;
    moveParticles(d, live, this.step, this.motionValues(), pull, env.trace ?? null, this.random);
  }

  /** A particle's age after `dt`, or null at the end of its life (the emitter's present life). */
  private agedBy(age: number, dt: number, life: number, single: boolean): number | null {
    if (single) {
      const next = Math.fround(age + dt);
      return life > 0 && next > life && this.node.loop ? 0 : next;
    }
    if (life >= 0 && age >= life) return null;
    return Math.max(0, Math.fround(age + dt));
  }

  /** Same rules as the simulation's ageing, in float32. */
  private age(dt: number, single: boolean): void {
    const life = Math.fround(this.lifeExp);
    let gone = 0;
    for (let i = 0; i < this.liveCount; i++) {
      const slot = (this.first + i) % this.capacity;
      const age = this.agedBy(this.ages[slot], dt, life, single);
      if (age === null) gone++;
      else this.ages[slot] = age;
    }
    this.liveCount -= gone;
    this.first = this.liveCount ? (this.first + gone) % this.capacity : 0;
  }

  /** Report every packed record. */
  protected reportAll(): void {
    this.writeSlots.length = this.liveCount;
    for (let i = 0; i < this.liveCount; i++) this.writeSlots[i] = i;
  }

  private birth(dt: number, env: EmitterEnvironment): void {
    if (this.updateMode === 'Explosion') {
      this.birthBurst(dt, env);
      return;
    }
    if (this.disabled || Math.trunc(this.birthRate) <= 0) return;
    if (this.node.spaceType === 1) {
      this.birthTrail(dt, env);
      return;
    }
    const quota = this.fountainQuota(dt);
    this.makeRoom(quota);
    for (let i = 0; i < quota; i++) this.spawn(dt, env);
  }

  /** Grow the store when `count` more particles do not fit. */
  private makeRoom(count: number): void {
    const need = this.liveCount + count;
    if (need > this.capacity) this.ensureCapacity(Math.max(this.capacity * 2, need, this.requiredCapacity()));
  }

  /** The whole birth rate at once; a detonation right after another one adds nothing. */
  private birthBurst(dt: number, env: EmitterEnvironment): void {
    const fires = this.detonated && !this.burstLastTick;
    this.burstLastTick = this.detonated;
    this.detonated = false;
    const count = Math.trunc(this.birthRate);
    if (!fires || this.disabled || count <= 0) return;
    const { blastRadius, blastLength } = this.node;
    if (blastRadius > 0 && blastLength > 0) this.pendingBlast = { radius: blastRadius, length: blastLength };
    this.makeRoom(count);
    for (let i = 0; i < count; i++) this.spawn(dt, env);
  }

  /** One particle, re-born when it is missing; none while birthRate is 0. */
  private birthSingle(dt: number, env: EmitterEnvironment): void {
    if (Math.trunc(this.birthRate) === 0) {
      this.liveCount = 0;
      this.first = 0;
      return;
    }
    if (this.liveCount > 0) return;
    this.makeRoom(1);
    this.spawn(dt, env);
  }

  /** Fountain births: after each 1/birthRate seconds, a batch that may come out empty. */
  private fountainQuota(dt: number): number {
    let rate = this.birthRate;
    this.birthTimer += dt;
    if (this.birthTimer < 1 / rate) return 0;
    const spread = roundEven(this.birthRateRandom);
    if (spread > 0) {
      const jitter = Math.floor(this.random() * spread);
      rate = Math.max(0, this.random() < 0.5 ? rate - jitter : rate + jitter);
    }
    const count = Math.trunc(rate * this.birthTimer) % (Math.trunc(rate) + 1);
    this.birthTimer = 0;
    return count;
  }

  /**
   * Trail births: birthRate particles per world unit the emitter travels.
   * Without a birth area they are laid out evenly along the way travelled.
   */
  private birthTrail(dt: number, env: EmitterEnvironment): void {
    const step = this.step;
    const travel = this.trailRest.add(step.position).sub(step.previousPosition);
    const distance = travel.length();
    const count = Math.min(MAX_FIRST_CAPACITY, Math.trunc(distance * this.birthRate));
    if (count <= 0) return;
    const dir = _trailDir.copy(travel).multiplyScalar(1 / distance);
    const spacing = 1 / this.birthRate;
    const spaced = this.size.x === 0 && this.size.y === 0;
    this.makeRoom(count);
    for (let i = 0; i < count; i++) {
      const record = this.spawn(dt, env);
      if (!spaced) continue;
      // A lone particle marks where the travel began.
      const along = this.liveCount < 2 ? 0 : (i + 1) * spacing;
      const d = this.writeData;
      d[record] = step.position.x + dir.x * (along - distance);
      d[record + 1] = step.position.y + dir.y * (along - distance);
      d[record + 2] = step.position.z + dir.z * (along - distance);
    }
    travel.addScaledVector(dir, -count * spacing);
  }

  /** Initialise a particle: random spot on the birth plane, spread direction, speed along it. */
  private spawn(dt: number, env: EmitterEnvironment): number {
    const step = this.step;
    const slot = (this.first + this.liveCount) % this.capacity;
    // Birth position: emitter origin plus a random offset on its local X/Y.
    // Single and chunk emitters keep their birth area on a scaled object.
    const scale = this.updateMode === 'Single' || this.hasChunk ? 1 : this.objectScale;
    const ox = (this.random() - 0.5) * this.size.x * scale;
    const oy = (this.random() - 0.5) * this.size.y * scale;
    const birth = _a.set(1, 0, 0).applyQuaternion(step.rotation).multiplyScalar(ox)
      .add(_b.set(0, 1, 0).applyQuaternion(step.rotation).multiplyScalar(oy))
      .add(step.position);
    // Direction: tilt about the emitter's X by up to spread/2, then twist about its Z.
    const dir = _dir.copy(step.rotation);
    if (this.spread !== 0) this.randomDirection(dir, birth, env.cameraPosition);
    const speed = this.velocity + this.velocityJitter();
    const vel = _c.set(0, 0, 1).applyQuaternion(dir).multiplyScalar(speed);

    const record = this.reserveWrite(slot);
    const d = this.writeData;
    d[record + PARTICLE_POSITION] = birth.x; d[record + PARTICLE_POSITION + 1] = birth.y; d[record + PARTICLE_POSITION + 2] = birth.z;
    d[record + PARTICLE_AGE] = 0;
    d[record + PARTICLE_VELOCITY] = vel.x; d[record + PARTICLE_VELOCITY + 1] = vel.y; d[record + PARTICLE_VELOCITY + 2] = vel.z;
    d[record + PARTICLE_SERIAL] = this.selfMoved ? ++this.serial : 0;
    d[record + PARTICLE_TAIL] = birth.x; d[record + PARTICLE_TAIL + 1] = birth.y; d[record + PARTICLE_TAIL + 2] = birth.z;
    d[record + PARTICLE_FRAME] = this.birthFrame();
    this.inheritVelocity(birth, dt, _d);
    d[record + PARTICLE_INHERIT] = _d.x; d[record + PARTICLE_INHERIT + 1] = _d.y; d[record + PARTICLE_INHERIT + 2] = _d.z;
    d[record + PARTICLE_STATE] = PARTICLE_NEWBORN;
    d[record + PARTICLE_ROTATION] = dir.x; d[record + PARTICLE_ROTATION + 1] = dir.y; d[record + PARTICLE_ROTATION + 2] = dir.z; d[record + PARTICLE_ROTATION + 3] = dir.w;
    d[record + PARTICLE_SPIN] = 0;
    d[record + PARTICLE_FRAME_CLOCK] = 0;

    this.ages[slot] = 0;
    this.liveCount++;
    return record;
  }

  /** Where `slot`'s record goes: its own place when records are packed here, else the next write. */
  private reserveWrite(slot: number): number {
    const packed = this.selfMoved || this.warming;
    const index = packed ? slot : this.writeSlots.length;
    if (!packed) this.writeSlots.push(slot);
    const need = (index + 1) * PARTICLE_FLOATS;
    if (this.writeData.length < need) {
      const next = new Float32Array(Math.max(need, this.writeData.length * 2, PARTICLE_FLOATS * 8));
      next.set(this.writeData);
      this.writeData = next;
    }
    return index * PARTICLE_FLOATS;
  }

  /** The first frame of the sheet, or any frame of the range for random-start emitters. */
  protected birthFrame(): number {
    const start = Math.trunc(this.frameStart);
    if (!this.node.flags?.isRandom) return start;
    const range = Math.abs(Math.trunc(this.frameEnd - this.frameStart) + 1);
    return range > 0 ? start + Math.floor(this.random() * range) : start;
  }

  /** Signed random speed in hundredths, up to randVelocity. */
  private velocityJitter(): number {
    if (!(this.randVelocity > 0.01)) return 0;
    const cents = Math.trunc(this.randVelocity * 100);
    return cents > 0 ? this.signedCents(cents) : 0;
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

  protected requiredCapacity(): number {
    if (this.updateMode === 'Single') return 1;
    const life = Math.max(1, Math.ceil(this.lifeExp >= 0 ? this.lifeExp : 1));
    const rate = Math.max(1, Math.ceil(this.birthRate || 1));
    return Math.min(MAX_FIRST_CAPACITY, Math.max(8, life * rate * 2));
  }

  protected ensureCapacity(capacity: number): void {
    if (capacity <= this.capacity) return;
    const { ages, first } = this;
    this.ages = new Float32Array(capacity);
    this.ages.set(ages.subarray(first));
    this.ages.set(ages.subarray(0, first), ages.length - first);
    this.turned = first;
    this.first = 0;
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
