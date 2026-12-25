// MDL emitter particle simulation, one invocation per particle slot. Every
// emitter's slots live in one buffer and step in one dispatch: a workgroup
// takes one task, up to 64 slots of one emitter, and that emitter's step.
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
//
// Bouncing emitters trace each standard step (start to end) against the
// area walkmesh, floors and walls alike (group 1: a BVH over the room
// walkmesh triangles). At the first hit the particle snaps to the contact,
// its velocity is mirrored about the face normal and scaled by 0.75, with Z
// further scaled by clamp(0.033 / dt, 0.5, 1) * bounceCo (bounceCo 0 stops
// it dead). A particle left slower than sqrt(0.5) rests (state 3) 0.02 off
// the face (plus its start size for splat emitters), keeping the face
// normal in velocity.xyz, and ages in place; renderers lay it on the face.
//
// Weather emitters (rain, snow) fold each standard step's X/Y into a 10 x 10
// box around the camera with a truncating fmod, so the FX stays with the
// view as its models follow the camera; the motion-blur tail moves along.
//
// Wind-affected standard motion also drifts away from each point-source gust
// (group 2) it is inside: by (radius - d) / radius * strength per second
// along the direction from the centre, d the largest axis distance.

struct Particle {
  // xyz position, w age
  position: vec4<f32>,
  // xyz velocity, w max age (-1 = forever)
  velocity: vec4<f32>,
  // xyz motion-blur tail, w texture frame
  tail: vec4<f32>,
  // xyz inherited velocity, w state (0 free, 1 alive, 2 newborn, 3 resting:
  // velocity.xyz the contact normal)
  inherit: vec4<f32>,
};

struct SimParams {
  // x dt, y mass * 9.81, z flags, w the emitter's slots in use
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
  // x bounceCo, y extra lift off the face when resting (splat size),
  // zw weather wrap centre (camera XY)
  bounce: vec4<f32>,
};

@group(0) @binding(0) var<storage, read> steps: array<SimParams>;
// x step, y first slot in the buffer, z slots to step
@group(0) @binding(1) var<storage, read> tasks: array<vec4<u32>>;
@group(0) @binding(2) var<storage, read_write> particles: array<Particle>;

// This invocation's step.
var<private> job: u32;

const SIM_INHERIT: u32 = 1u;
const SIM_INHERIT_PART: u32 = 2u;
const SIM_INHERIT_LOCAL: u32 = 4u;
const SIM_INHERIT_VEL: u32 = 8u;
const SIM_MOTION_BLUR: u32 = 16u;
const SIM_SINGLE: u32 = 32u;
const SIM_ROTATE_INHERIT: u32 = 64u;
const SIM_P2P_GRAVITY: u32 = 128u;
const SIM_P2P_BEZIER: u32 = 256u;
const SIM_BOUNCE: u32 = 512u;
const SIM_WEATHER: u32 = 1024u;
const SIM_POINT_WIND: u32 = 2048u;
const MAX_POINT_WINDS: u32 = 16u;

struct PointWinds {
  // x gust count
  count: vec4<f32>,
  // xyz centre, w radius
  sources: array<vec4<f32>, 16>,
  // x strength
  strengths: array<vec4<f32>, 16>,
};
@group(2) @binding(0) var<uniform> pointWinds: PointWinds;

fn point_wind(pos: vec3<f32>) -> vec3<f32> {
  var result = vec3<f32>(0.0);
  let count = min(u32(pointWinds.count.x), MAX_POINT_WINDS);
  for (var i = 0u; i < count; i++) {
    let src = pointWinds.sources[i];
    let delta = pos - src.xyz;
    let d = max(max(abs(delta.x), abs(delta.y)), abs(delta.z));
    let len = length(delta);
    if (d < src.w && len > 1e-8) {
      result += delta * (((src.w - d) / src.w) * pointWinds.strengths[i].x / len);
    }
  }
  return result;
}
const WEATHER_HALF: f32 = 5.0;

// One axis of the weather wrap: offset from the centre folded into about
// [-half, half] the way C fmod truncates.
fn weather_fold(offset: f32) -> f32 {
  let d = offset + WEATHER_HALF;
  let period = WEATHER_HALF * 2.0;
  return select((d % period) - WEATHER_HALF, (d % period) + WEATHER_HALF, d < 0.0);
}
const STATE_RESTING: f32 = 3.0;

// A particle that just came to rest drops its tail and inherited velocity.
fn settle(p: ptr<function, Particle>) {
  if ((*p).inherit.w < 2.5) { return; }
  (*p).tail = vec4<f32>((*p).position.xyz, (*p).tail.w);
  (*p).inherit = vec4<f32>(0.0, 0.0, 0.0, STATE_RESTING);
}

// Walkmesh BVH node: min.xyz + left child (internal) or first triangle
// (leaf); max.xyz + triangle count, -1 for internal nodes (right child is
// left + 1).
struct BvhNode {
  min: vec4<f32>,
  max: vec4<f32>,
};

// v0, edge1, edge2, unit normal (xyz each).
struct Triangle {
  v0: vec4<f32>,
  e1: vec4<f32>,
  e2: vec4<f32>,
  normal: vec4<f32>,
};

@group(1) @binding(0) var<storage, read> bvhNodes: array<BvhNode>;
@group(1) @binding(1) var<storage, read> bvhTriangles: array<Triangle>;

const BVH_STACK: u32 = 32u;
// Contacts closer than this to the segment start are the surface the
// particle already sits on.
const HIT_EPSILON: f32 = 1e-4;
// A bounced particle leaves the face by this much so the next step's trace
// starts in front of it.
const BOUNCE_LIFT: f32 = 0.002;
// Barycentric slack so a step crossing the shared edge of two faces can't
// slip between them.
const EDGE_SLACK: f32 = 1e-4;

// Segment a -> a + d against the walkmesh. Returns the first hit as
// (fraction of d, face normal), fraction > 1 when nothing is hit.
fn trace_walkmesh(a: vec3<f32>, d: vec3<f32>) -> vec4<f32> {
  var best = 1.0;
  var normal = vec3<f32>(0.0, 0.0, 1.0);
  var hit = false;
  let inv = vec3<f32>(1.0) / select(d, vec3<f32>(1e-12), abs(d) < vec3<f32>(1e-12));
  var stack: array<u32, BVH_STACK>;
  var sp = 1u;
  stack[0] = 0u;
  while (sp > 0u) {
    sp = sp - 1u;
    let node = bvhNodes[stack[sp]];
    let t0 = (node.min.xyz - a) * inv;
    let t1 = (node.max.xyz - a) * inv;
    let near = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), max(min(t0.z, t1.z), 0.0));
    let far = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), min(max(t0.z, t1.z), best));
    if (near > far) { continue; }
    let count = i32(node.max.w);
    let first = u32(node.min.w);
    if (count < 0) {
      if (sp + 2u <= BVH_STACK) {
        stack[sp] = first + 1u;
        stack[sp + 1u] = first;
        sp = sp + 2u;
      }
      continue;
    }
    for (var k = 0u; k < u32(count); k = k + 1u) {
      let tri = bvhTriangles[first + k];
      let pv = cross(d, tri.e2.xyz);
      let det = dot(tri.e1.xyz, pv);
      if (abs(det) < 1e-12) { continue; }
      let f = 1.0 / det;
      let s = a - tri.v0.xyz;
      let u = dot(s, pv) * f;
      if (u < -EDGE_SLACK || u > 1.0 + EDGE_SLACK) { continue; }
      let q = cross(s, tri.e1.xyz);
      let v = dot(d, q) * f;
      if (v < -EDGE_SLACK || u + v > 1.0 + EDGE_SLACK) { continue; }
      let t = dot(tri.e2.xyz, q) * f;
      if (t > HIT_EPSILON && t < best) {
        best = t;
        normal = tri.normal.xyz;
        hit = true;
      }
    }
  }
  if (!hit) { return vec4<f32>(2.0, normal); }
  // Face the side the particle came from.
  return vec4<f32>(best, select(normal, -normal, dot(normal, d) > 0.0));
}

// Bounce a particle that hit the walkmesh moving from `start` to `pos`.
fn bounce_walkmesh(flags: u32, start: vec3<f32>, pos: ptr<function, vec3<f32>>, vel: ptr<function, vec3<f32>>, state: ptr<function, f32>, dt: f32) {
  if ((flags & SIM_BOUNCE) == 0u) { return; }
  let d = *pos - start;
  if (dot(d, d) < 1e-12) { return; }
  let hit = trace_walkmesh(start, d);
  if (hit.x > 1.0) { return; }
  let n = hit.yzw;
  let contact = start + d * hit.x;
  var v = vec3<f32>(0.0);
  let bounceCo = steps[job].bounce.x;
  if (bounceCo != 0.0) {
    v = (*vel - 2.0 * dot(*vel, n) * n) * 0.75;
    v.z = v.z * clamp(0.033 / max(dt, 1e-6), 0.5, 1.0) * bounceCo;
  }
  if (dot(v, v) < 0.5) {
    *pos = contact + n * (0.02 + steps[job].bounce.y);
    *vel = n;
    *state = STATE_RESTING;
    return;
  }
  *pos = contact + n * BOUNCE_LIFT;
  *vel = v;
}

fn rotate(q: vec4<f32>, v: vec3<f32>) -> vec3<f32> {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

@compute @workgroup_size(64)
fn cs_main(@builtin(workgroup_id) group: vec3<u32>, @builtin(local_invocation_index) local: u32) {
  let task = tasks[group.x];
  if (local >= task.z) { return; }
  job = task.x;
  let i = task.y + local;
  var p = particles[i];
  let state = p.inherit.w;
  if (state < 0.5) { return; }
  if (state > 1.5 && state < 2.5) {
    p.inherit.w = 1.0;
    particles[i] = p;
    return;
  }
  let dt = steps[job].step.x;
  let flags = u32(steps[job].step.z);
  let maxAge = p.velocity.w;
  var age = p.position.w;
  if ((flags & SIM_SINGLE) != 0u) {
    age = age + dt;
    if (maxAge > 0.0 && age > maxAge) { age = 0.0; }
  } else if (maxAge >= 0.0 && age >= maxAge) {
    p.position.w = 0.0;
    p.inherit.w = 0.0;
    particles[i] = p;
    return;
  } else {
    age = age + dt;
    if (maxAge > 0.0 && age > maxAge) { age = maxAge; }
  }
  p.position.w = age;
  if (state > 2.5) {
    particles[i] = p;
    return;
  }

  var pos = p.position.xyz;
  let start = pos;
  var alive = 1.0;
  var vel = p.velocity.xyz;
  var tail = p.tail.xyz;
  if ((flags & SIM_MOTION_BLUR) != 0u) {
    tail = mix(tail, pos, steps[job].position.w);
  }
  let moved = steps[job].position.xyz - steps[job].previous.xyz;
  if ((flags & SIM_INHERIT) != 0u) {
    if ((flags & SIM_ROTATE_INHERIT) != 0u) {
      pos = rotate(steps[job].deltaRotation, pos - steps[job].previous.xyz) + steps[job].position.xyz;
      vel = rotate(steps[job].deltaRotation, vel);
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
    let toTarget = steps[job].p2pTarget.xyz - pos;
    let distSq = dot(toTarget, toTarget);
    if (steps[job].p2pTarget.w > 0.0 && distSq < steps[job].p2pTarget.w) {
      p.position.w = 0.0;
      p.inherit.w = 0.0;
      particles[i] = p;
      return;
    }
    pos = pos + vel * dt;
    let drag = steps[job].p2pControl1.w;
    vel = vel * select(0.0, pow(drag, dt), drag > 0.0);
    let gravity = steps[job].p2pControl2.w;
    if (gravity != 0.0 && distSq > 1e-12) {
      let pull = toTarget * inverseSqrt(distSq) * gravity * dt;
      pos = pos + pull * dt;
      vel = vel + pull;
    }
    vel.z = vel.z - steps[job].step.y * dt;
    p.position = vec4<f32>(pos, age);
    p.velocity = vec4<f32>(vel, maxAge);
    p.tail = vec4<f32>(tail, p.tail.w);
    p.inherit.w = alive;
    settle(&p);
    particles[i] = p;
    return;
  }
  if ((flags & SIM_P2P_BEZIER) != 0u) {
    let free = pos + vel * dt + steps[job].wind.xyz;
    let t = clamp(age / max(steps[job].wind.w, 1e-6), 0.0, 1.0);
    let u = 1.0 - t;
    let curve = steps[job].position.xyz * (u * u * u) + steps[job].p2pControl1.xyz * (3.0 * u * u * t)
      + steps[job].p2pControl2.xyz * (3.0 * u * t * t) + steps[job].p2pTarget.xyz * (t * t * t);
    let drag = steps[job].p2pControl1.w;
    let w = select(1.0, pow(max(t * t * t, 1e-30), drag), drag > 0.0);
    vel.z = vel.z - steps[job].step.y * dt;
    vel = vel * steps[job].previous.w;
    pos = mix(free, curve, w);
    p.position = vec4<f32>(pos, age);
    p.velocity = vec4<f32>(vel, maxAge);
    p.tail = vec4<f32>(tail, p.tail.w);
    p.inherit.w = alive;
    settle(&p);
    particles[i] = p;
    return;
  }

  pos = pos + vel * dt;
  var inherit = p.inherit.xyz;
  if ((flags & SIM_INHERIT_VEL) != 0u) {
    pos = pos + inherit * dt;
    inherit = inherit * steps[job].previous.w;
  }
  if ((flags & SIM_POINT_WIND) != 0u) { pos = pos + point_wind(pos) * dt; }
  pos = pos + steps[job].wind.xyz;
  vel.z = vel.z - steps[job].step.y * dt;
  bounce_walkmesh(flags, start, &pos, &vel, &alive, dt);
  if ((flags & SIM_WEATHER) != 0u) {
    let center = steps[job].bounce.zw;
    let wrapped = center + vec2<f32>(weather_fold(pos.x - center.x), weather_fold(pos.y - center.y));
    tail = vec3<f32>(tail.xy + (wrapped - pos.xy), tail.z);
    pos = vec3<f32>(wrapped, pos.z);
  }

  p.position = vec4<f32>(pos, age);
  p.velocity = vec4<f32>(vel, maxAge);
  p.tail = vec4<f32>(tail, p.tail.w);
  p.inherit = vec4<f32>(inherit, alive);
  settle(&p);
  particles[i] = p;
}
