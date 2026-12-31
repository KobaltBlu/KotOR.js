import { Quaternion, Vector3 } from "@math";

/** Floats per particle record (see PARTICLE_* offsets). */
export const PARTICLE_FLOATS = 24;
/**
 * Record layout: position xyz + age, velocity xyz + (unused), tail xyz +
 * sheet frame, inherited velocity xyz + state, rotation xyzw, spin angle +
 * frame clock + strip start + strip size.
 */
export const PARTICLE_POSITION = 0;
export const PARTICLE_AGE = 3;
export const PARTICLE_VELOCITY = 4;
/** Birth number of a particle whose emitter moves it on the CPU, 0 otherwise. */
export const PARTICLE_SERIAL = 7;
export const PARTICLE_TAIL = 8;
export const PARTICLE_FRAME = 11;
export const PARTICLE_INHERIT = 12;
export const PARTICLE_STATE = 15;
/** Set at birth (the emitter's orientation tilted within the spread), or +Z onto the surface once resting. */
export const PARTICLE_ROTATION = 16;
/** particleRot x time. */
export const PARTICLE_SPIN = 20;
/** Age the next sheet frame is counted from. */
export const PARTICLE_FRAME_CLOCK = 21;
/** Linked: 1 on the first particle of a strip, which nothing before it joins on to. */
export const PARTICLE_STRIP_START = 22;
/** Linked: the strip's share of the emitter's sizes (0 = all of it). */
export const PARTICLE_STRIP_SCALE = 23;

/** Record state: free slot. */
export const PARTICLE_DEAD = 0;
export const PARTICLE_ALIVE = 1;
/** Born this tick: alive, but not moved until the next tick. */
export const PARTICLE_NEWBORN = 2;
/** Came to rest on the walkmesh. */
export const PARTICLE_RESTING = 3;

/** Sim flags (bit set the simulation step reads). */
export const SIM_INHERIT = 1;
export const SIM_INHERIT_PART = 2;
export const SIM_INHERIT_LOCAL = 4;
export const SIM_INHERIT_VEL = 8;
export const SIM_MOTION_BLUR = 16;
export const SIM_SINGLE = 32;
export const SIM_ROTATE_INHERIT = 64;
/** The node's loop value is set (the single particle's life and ordered sheets start over). */
export const SIM_LOOP = 128;
/** An ordered sheet that has run out starts over (TSL only: K1 holds its last frame). */
export const SIM_SHEET_LOOP = 256;
/** Bounce off the area walkmesh (floors and walls); slow particles come to rest on it. */
export const SIM_BOUNCE = 512;
/** Weather: live particles wrap in X/Y around the camera (WEATHER_WRAP_HALF either side). */
export const SIM_WEATHER = 1024;
/** Carried by the area's wind and gusts. */
export const SIM_WIND = 2048;
/** Sheets count from each particle's last step and wrap (random start frames). */
export const SIM_FRAME_RANDOM = 4096;
/** Every sheet step picks any frame of the range. */
export const SIM_FRAME_ANY = 8192;

/** Half extent of the weather wrap box around the camera. */
export const WEATHER_WRAP_HALF = 5;

const GRAVITY = 9.81;
/** Speed squared below which a bounced particle comes to rest. */
const REST_SPEED_SQ = 0.5;
const REST_LIFT = 0.02;
const P2P_BOUNCE_LIFT = 0.005;
const STANDARD_BOUNCE_LIFT = 0.002;

/** First surface on the segment `from` + t x `delta`, t in 0..1; the normal faces `from`. */
export type SegmentTrace = (from: Vector3, delta: Vector3, normal: Vector3) => number | null;

/** How far the wind carries something at `position` in `seconds`. */
export type WindSample = (position: Vector3, seconds: number) => { x: number; y: number; z: number };

/** What moves an emitter's particles for one step. */
export interface EmitterMotionStep {
  delta: number;
  flags: number;
  position: Vector3;
  previousPosition: Vector3;
  deltaRotation: Quaternion;
  /** Distance the emitter itself moved. */
  partDelta: Vector3;
  /** Distance the owning object moved. */
  objectDelta: Vector3;
  objectPosition: Vector3;
  previousObjectPosition: Vector3;
  objectDeltaRotation: Quaternion;
  /** The area wind for particles moved here, or null. */
  wind: WindSample | null;
  blur: number;
  weatherCenter: Vector3;
}

/** The emitter values the motion reads. */
export interface EmitterMotionValues {
  life: number;
  mass: number;
  spin: number;
  bounceCo: number;
  /** Extra lift off the surface for resting particles. */
  restLift: number;
  fps: number;
  frameStart: number;
  frameEnd: number;
}

/** A point-to-point emitter's pull for one step. */
export interface EmitterPull {
  /** Curved form (else pulled by gravity). */
  curved: boolean;
  target: Vector3;
  gravity: number;
  drag: number;
  threshold: number;
  combineTime: number;
  control1: Vector3;
  control2: Vector3;
}

const _pos = new Vector3();
const _start = new Vector3();
const _from = new Vector3();
const _vel = new Vector3();
const _tail = new Vector3();
const _d = new Vector3();
const _n = new Vector3();
const _q = new Quaternion();
const _axisZ = new Vector3(0, 0, 1);

/** Nearest whole number, halves to the even one. */
export function roundEven(v: number): number {
  const r = Math.round(v);
  return Math.abs(v % 1) === 0.5 && r % 2 !== 0 ? r - 1 : r;
}

/**
 * Step a particle's sheet frame once its age is a frame past its clock.
 * Ordered sheets then set the clock to frame / fps, counted from frame 0 of
 * the whole sheet, so a sheet that starts late lingers; random-start sheets
 * set it to the age, dropping the time left over, and wrap either way.
 * True when a step was due.
 */
export function stepSheetFrame(d: Float32Array, o: number, v: EmitterMotionValues, flags: number, random: () => number): boolean {
  if (!(v.fps > 0) || v.frameStart === v.frameEnd) return false;
  const interval = 1 / v.fps;
  const since = d[o + PARTICLE_AGE] - d[o + PARTICLE_FRAME_CLOCK];
  if (since < interval) return false;
  const wraps = (flags & SIM_FRAME_RANDOM) !== 0;
  const first = roundEven(v.frameStart);
  const last = roundEven(v.frameEnd);
  let frame = d[o + PARTICLE_FRAME];
  if (flags & SIM_FRAME_ANY) {
    frame = Math.floor(random() * (Math.abs(last - first) + 1));
  } else {
    const count = Math.max(1, Math.floor(since / interval));
    if (v.frameStart <= v.frameEnd) {
      frame += count;
      if (wraps) while (frame > last) frame -= last - first + 1;
      else if (frame > last) frame = flags & SIM_SHEET_LOOP ? first : last;
    } else {
      frame -= count;
      if (wraps) while (frame < last) frame += first - last + 1;
      else if (frame < first) frame = first;
    }
  }
  d[o + PARTICLE_FRAME] = frame;
  const undying = v.life < 0;
  if (undying) d[o + PARTICLE_AGE] = 0;
  d[o + PARTICLE_FRAME_CLOCK] = wraps ? d[o + PARTICLE_AGE] : frame * interval;
  return true;
}

/** Fold an offset into the weather box the way a truncating fmod does. */
function weatherFold(offset: number): number {
  const d = offset + WEATHER_WRAP_HALF;
  const m = d % (WEATHER_WRAP_HALF * 2);
  return d < 0 ? m + WEATHER_WRAP_HALF : m - WEATHER_WRAP_HALF;
}

function rest(d: Float32Array, o: number, normal: Vector3): void {
  _q.setFromUnitVectors(_axisZ, normal);
  d[o + PARTICLE_ROTATION] = _q.x; d[o + PARTICLE_ROTATION + 1] = _q.y; d[o + PARTICLE_ROTATION + 2] = _q.z; d[o + PARTICLE_ROTATION + 3] = _q.w;
  d[o + PARTICLE_STATE] = PARTICLE_RESTING;
}

function reflect(v: Vector3, normal: Vector3): Vector3 {
  return v.addScaledVector(normal, -2 * v.dot(normal));
}

/**
 * Move `count` records one step on the CPU. Point-to-point and linked
 * emitters always move here (a target reached stops the rest of that frame,
 * and linked ones draw in birth order), and every emitter while it warms up;
 * other emitters move in odysseyParticleSim.wgsl by the same standard rules.
 * Ages have already advanced.
 */
export function moveParticles(d: Float32Array, count: number, s: EmitterMotionStep, v: EmitterMotionValues, pull: EmitterPull | null, trace: SegmentTrace | null, random: () => number): void {
  const dt = s.delta;
  const decay = Math.abs(1 - dt);
  const bounces = (s.flags & SIM_BOUNCE) !== 0 && trace !== null;
  for (let i = 0; i < count; i++) {
    const o = i * PARTICLE_FLOATS;
    if (s.flags & SIM_MOTION_BLUR) {
      for (let k = 0; k < 3; k++) d[o + PARTICLE_TAIL + k] += (d[o + PARTICLE_POSITION + k] - d[o + PARTICLE_TAIL + k]) * s.blur;
    }
    d[o + PARTICLE_SPIN] += v.spin * dt;
  }
  for (let i = 0; i < count; i++) {
    const o = i * PARTICLE_FLOATS;
    // A particle at rest stays put; point-to-point ones keep being pulled.
    if (!pull && d[o + PARTICLE_STATE] === PARTICLE_RESTING) continue;
    _pos.set(d[o], d[o + 1], d[o + 2]);
    _from.copy(_pos);
    _vel.set(d[o + PARTICLE_VELOCITY], d[o + PARTICLE_VELOCITY + 1], d[o + PARTICLE_VELOCITY + 2]);
    _tail.set(d[o + PARTICLE_TAIL], d[o + PARTICLE_TAIL + 1], d[o + PARTICLE_TAIL + 2]);
    follow(s, pull);
    _start.copy(_pos);
    _pos.addScaledVector(_vel, dt);
    if (s.wind && s.flags & SIM_WIND) _pos.add(_d.copy(s.wind(_start, dt) as Vector3));

    if (pull && !pull.curved) {
      const reach = pull.threshold * pull.threshold;
      _d.subVectors(pull.target, _start);
      if (_d.lengthSq() <= reach) {
        // Arrived: gone next frame, and the particles after it wait too.
        d[o + PARTICLE_AGE] = v.life;
        break;
      }
      _vel.multiplyScalar(Math.pow(pull.drag, dt));
      _d.normalize().multiplyScalar(pull.gravity * dt);
      _pos.addScaledVector(_d, dt);
      _vel.add(_d);
      if (segmentDistanceSq(_start, _pos, pull.target) <= reach) d[o + PARTICLE_AGE] = v.life;
    } else if (pull) {
      const t = Math.min(1, d[o + PARTICLE_AGE] / v.life);
      const u = 1 - t;
      const joined = Math.pow(t * t * t, pull.combineTime);
      _d.copy(s.position).multiplyScalar(u * u * u)
        .addScaledVector(pull.control1, 3 * u * u * t)
        .addScaledVector(pull.control2, 3 * u * t * t)
        .addScaledVector(pull.target, t * t * t);
      _pos.lerp(_d, joined);
    }

    for (let k = 0; k < 3; k++) {
      const at = o + PARTICLE_INHERIT + k;
      _pos.setComponent(k, _pos.getComponent(k) + d[at] * dt);
      d[at] *= decay;
    }
    _vel.z -= v.mass * GRAVITY * dt;

    if (bounces) {
      _d.subVectors(_pos, _from);
      const hit = _d.lengthSq() < 1e-12 ? null : trace(_from, _d, _n);
      if (hit !== null) {
        _pos.copy(_from).addScaledVector(_d, hit);
        if (pull) {
          reflect(_vel, _n).multiplyScalar(v.bounceCo);
          _pos.addScaledVector(_n, P2P_BOUNCE_LIFT);
        } else if (v.bounceCo === 0) {
          _vel.set(0, 0, 0);
        } else {
          reflect(_vel, _n).multiplyScalar(0.75);
          _vel.z *= Math.min(1, Math.max(0.5, 0.033 / dt)) * v.bounceCo;
        }
        if (_vel.lengthSq() < REST_SPEED_SQ) {
          rest(d, o, _n);
          _pos.addScaledVector(_n, REST_LIFT + v.restLift);
        } else if (!pull) {
          _pos.addScaledVector(_n, STANDARD_BOUNCE_LIFT);
        }
      }
    }
    if (s.flags & SIM_WEATHER) {
      const x = s.weatherCenter.x + weatherFold(_pos.x - s.weatherCenter.x);
      const y = s.weatherCenter.y + weatherFold(_pos.y - s.weatherCenter.y);
      _tail.x += x - _pos.x; _tail.y += y - _pos.y;
      _pos.x = x; _pos.y = y;
    }
    d[o] = _pos.x; d[o + 1] = _pos.y; d[o + 2] = _pos.z;
    d[o + PARTICLE_VELOCITY] = _vel.x; d[o + PARTICLE_VELOCITY + 1] = _vel.y; d[o + PARTICLE_VELOCITY + 2] = _vel.z;
    d[o + PARTICLE_TAIL] = _tail.x; d[o + PARTICLE_TAIL + 1] = _tail.y; d[o + PARTICLE_TAIL + 2] = _tail.z;
  }
  for (let i = 0; i < count; i++) stepSheetFrame(d, i * PARTICLE_FLOATS, v, s.flags, random);
}

/** Carry a particle along with its emitter or its emitter's object. */
function follow(s: EmitterMotionStep, pull: EmitterPull | null): void {
  if (s.flags & SIM_INHERIT) {
    _pos.sub(s.previousPosition).applyQuaternion(s.deltaRotation).add(s.position);
    _vel.applyQuaternion(s.deltaRotation);
  }
  // The curved form is tied to its emitter by the curve itself.
  if (pull?.curved) return;
  if (s.flags & SIM_INHERIT_LOCAL) {
    if (pull) {
      _pos.sub(s.previousObjectPosition).applyQuaternion(s.objectDeltaRotation).add(s.previousObjectPosition);
      _vel.applyQuaternion(s.objectDeltaRotation);
    }
    _pos.add(s.objectDelta);
    _tail.add(s.objectDelta);
  }
  if (s.flags & SIM_INHERIT_PART) {
    if (pull) {
      _d.subVectors(s.position, s.partDelta);
      _pos.sub(_d).applyQuaternion(s.objectDeltaRotation).add(_d);
      _vel.applyQuaternion(s.objectDeltaRotation);
    }
    _pos.add(s.partDelta);
    _tail.add(s.partDelta);
    if (pull) _tail.sub(s.objectPosition).applyQuaternion(s.objectDeltaRotation).add(s.objectPosition);
  }
}

function segmentDistanceSq(a: Vector3, b: Vector3, p: Vector3): number {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const len = dx * dx + dy * dy + dz * dz;
  let t = len > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / len : 0;
  t = Math.min(1, Math.max(0, t));
  const x = a.x + dx * t - p.x, y = a.y + dy * t - p.y, z = a.z + dz * t - p.z;
  return x * x + y * y + z * z;
}
