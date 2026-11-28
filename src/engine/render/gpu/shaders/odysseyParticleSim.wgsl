// MDL emitter particle simulation, one invocation per particle slot.
//
// The CPU (OdysseyParticleEmitter) owns births and ages its own copy of every
// slot with the same float32 rules used here, so both agree on which slots are
// free. Newborn records (state 2) are written by the CPU before this runs:
// they become alive without moving this step.
//
// Order per live particle: age (kill past max age, or loop it for the single
// update mode), pull the motion-blur tail towards the head, follow the
// emitter (inherit flags), then move: position += velocity * dt (+ inherited
// velocity, + wind), velocity.z -= mass * 9.81 * dt, inherited velocity
// decays by |1 - dt|.
//
// Point-to-point emitters replace the move (after the tail catch-up and the
// inherit flags, so particles and tails follow a moving emitter): gravity mode drifts, slows by
// drag^dt and is pulled towards the target at `gravity`, dying inside the
// threshold; Bezier mode inherits and drifts like a fountain, then blends
// onto the cubic from the emitter to the target at t = age / transit by
// (t^3)^drag, and its velocity decays by |1 - dt|.

struct EmitterParams {
  colorStart: vec4<f32>,
  colorMid: vec4<f32>,
  colorEnd: vec4<f32>,
  opacity: vec4<f32>,
  sizes: vec4<f32>,
  sizesY: vec4<f32>,
  percents: vec4<f32>,
  grid: vec4<f32>,
  axisX: vec4<f32>,
  axisY: vec4<f32>,
  axisZ: vec4<f32>,
  tint: vec4<f32>,
};

struct Particle {
  // xyz position, w age
  position: vec4<f32>,
  // xyz velocity, w max age (-1 = forever)
  velocity: vec4<f32>,
  // xyz motion-blur tail, w texture frame
  tail: vec4<f32>,
  // xyz inherited velocity, w state (0 free, 1 alive, 2 newborn)
  inherit: vec4<f32>,
};

struct ParticleBuffer {
  emitter: EmitterParams,
  particles: array<Particle>,
};

struct SimParams {
  // x dt, y mass * 9.81, z flags, w slots to step
  step: vec4<f32>,
  // xyz emitter position, w motion-blur fraction
  position: vec4<f32>,
  // xyz emitter position last step, w |1 - dt|
  previous: vec4<f32>,
  // rotation from last step's emitter orientation to this one
  deltaRotation: vec4<f32>,
  // xyz wind displacement this step, w Bezier transit seconds
  wind: vec4<f32>,
  // xyz point-to-point target, w gravity kill radius squared
  p2pTarget: vec4<f32>,
  // xyz Bezier control point 1, w drag
  p2pControl1: vec4<f32>,
  // xyz Bezier control point 2, w gravity
  p2pControl2: vec4<f32>,
};

const SIM_INHERIT: u32 = 1u;
const SIM_INHERIT_PART: u32 = 2u;
const SIM_INHERIT_LOCAL: u32 = 4u;
const SIM_INHERIT_VEL: u32 = 8u;
const SIM_MOTION_BLUR: u32 = 16u;
const SIM_SINGLE: u32 = 32u;
const SIM_ROTATE_INHERIT: u32 = 64u;
const SIM_P2P_GRAVITY: u32 = 128u;
const SIM_P2P_BEZIER: u32 = 256u;

@group(0) @binding(0) var<uniform> sim: SimParams;
@group(0) @binding(1) var<storage, read_write> buffer: ParticleBuffer;

fn rotate(q: vec4<f32>, v: vec3<f32>) -> vec3<f32> {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

@compute @workgroup_size(64)
fn cs_main(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  if (i >= u32(sim.step.w)) { return; }
  var p = buffer.particles[i];
  let state = p.inherit.w;
  if (state < 0.5) { return; }
  if (state > 1.5) {
    p.inherit.w = 1.0;
    buffer.particles[i] = p;
    return;
  }
  let dt = sim.step.x;
  let flags = u32(sim.step.z);
  let maxAge = p.velocity.w;
  var age = p.position.w;
  if ((flags & SIM_SINGLE) != 0u) {
    age = age + dt;
    if (maxAge > 0.0 && age > maxAge) { age = 0.0; }
  } else if (maxAge >= 0.0 && age >= maxAge) {
    p.position.w = 0.0;
    p.inherit.w = 0.0;
    buffer.particles[i] = p;
    return;
  } else {
    age = age + dt;
    if (maxAge > 0.0 && age > maxAge) { age = maxAge; }
  }
  p.position.w = age;

  var pos = p.position.xyz;
  var vel = p.velocity.xyz;
  var tail = p.tail.xyz;
  if ((flags & SIM_MOTION_BLUR) != 0u) {
    tail = mix(tail, pos, sim.position.w);
  }
  let moved = sim.position.xyz - sim.previous.xyz;
  if ((flags & SIM_INHERIT) != 0u) {
    if ((flags & SIM_ROTATE_INHERIT) != 0u) {
      pos = rotate(sim.deltaRotation, pos - sim.previous.xyz) + sim.position.xyz;
      vel = rotate(sim.deltaRotation, vel);
    } else {
      pos = pos + moved;
    }
  }
  if ((flags & SIM_INHERIT_PART) != 0u) {
    if ((flags & SIM_INHERIT) == 0u) { pos = pos + moved; }
    tail = tail + moved;
  }
  if ((flags & SIM_INHERIT_LOCAL) != 0u) {
    pos = pos + moved;
    tail = tail + moved;
  }

  if ((flags & SIM_P2P_GRAVITY) != 0u) {
    let toTarget = sim.p2pTarget.xyz - pos;
    let distSq = dot(toTarget, toTarget);
    if (sim.p2pTarget.w > 0.0 && distSq < sim.p2pTarget.w) {
      p.position.w = 0.0;
      p.inherit.w = 0.0;
      buffer.particles[i] = p;
      return;
    }
    pos = pos + vel * dt;
    let drag = sim.p2pControl1.w;
    vel = vel * select(0.0, pow(drag, dt), drag > 0.0);
    let gravity = sim.p2pControl2.w;
    if (gravity != 0.0 && distSq > 1e-12) {
      let pull = toTarget * inverseSqrt(distSq) * gravity * dt;
      pos = pos + pull * dt;
      vel = vel + pull;
    }
    vel.z = vel.z - sim.step.y * dt;
    p.position = vec4<f32>(pos, age);
    p.velocity = vec4<f32>(vel, maxAge);
    p.tail = vec4<f32>(tail, p.tail.w);
    p.inherit.w = 1.0;
    buffer.particles[i] = p;
    return;
  }
  if ((flags & SIM_P2P_BEZIER) != 0u) {
    let free = pos + vel * dt + sim.wind.xyz;
    let t = clamp(age / max(sim.wind.w, 1e-6), 0.0, 1.0);
    let u = 1.0 - t;
    let curve = sim.position.xyz * (u * u * u) + sim.p2pControl1.xyz * (3.0 * u * u * t)
      + sim.p2pControl2.xyz * (3.0 * u * t * t) + sim.p2pTarget.xyz * (t * t * t);
    let drag = sim.p2pControl1.w;
    let w = select(1.0, pow(max(t * t * t, 1e-30), drag), drag > 0.0);
    vel.z = vel.z - sim.step.y * dt;
    vel = vel * sim.previous.w;
    p.position = vec4<f32>(mix(free, curve, w), age);
    p.velocity = vec4<f32>(vel, maxAge);
    p.tail = vec4<f32>(tail, p.tail.w);
    p.inherit.w = 1.0;
    buffer.particles[i] = p;
    return;
  }

  pos = pos + vel * dt;
  var inherit = p.inherit.xyz;
  if ((flags & SIM_INHERIT_VEL) != 0u) {
    pos = pos + inherit * dt;
    inherit = inherit * sim.previous.w;
  }
  pos = pos + sim.wind.xyz;
  vel.z = vel.z - sim.step.y * dt;

  p.position = vec4<f32>(pos, age);
  p.velocity = vec4<f32>(vel, maxAge);
  p.tail = vec4<f32>(tail, p.tail.w);
  p.inherit = vec4<f32>(inherit, 1.0);
  buffer.particles[i] = p;
}
