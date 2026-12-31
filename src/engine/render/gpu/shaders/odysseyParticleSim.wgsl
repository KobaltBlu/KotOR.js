// MDL emitter particle simulation, one invocation per particle slot. Every
// emitter's slots live in one buffer and step in one dispatch: a workgroup
// takes one task, up to 64 slots of one emitter, and that emitter's step.
//
// The CPU (OdysseyParticleEmitter) owns births and ages its own copy of every
// slot with the same float32 rules used here, so both agree on which slots are
// free. Newborn records (state 2) are written by the CPU before this runs:
// they become alive without moving this step. Point-to-point and linked
// emitters move on the CPU (emitterMotion.ts, which holds the same standard
// rules) and never come here.
//
// Order per live particle: age (gone once past the emitter's life, or back to
// 0 for a looping single particle), pull the motion-blur tail towards the
// head, spin, follow the emitter (inherit flags), then move:
// position += velocity * dt (+ inherited velocity, + wind),
// velocity.z -= mass * 9.81 * dt, inherited velocity decays by |1 - dt|; last,
// step the sheet frame.
//
// Bouncing emitters trace each step (start to end) against the area walkmesh,
// floors and walls alike (group 1: a BVH over the room walkmesh triangles).
// At the first hit the particle snaps to the contact, its velocity is mirrored
// about the face normal and scaled by 0.75, with Z further scaled by
// clamp(0.033 / dt, 0.5, 1) * bounceCo (bounceCo 0 stops it dead). A particle
// left slower than sqrt(0.5) rests (state 3) 0.02 off the face (plus its start
// size for chunk emitters), turned onto the face, and ages in place.
//
// Weather emitters (rain, snow) fold each step's X/Y into a 10 x 10 box around
// the camera with a truncating fmod, so the FX stays with the view as its
// models follow the camera; the motion-blur tail moves along.
//
// Wind-affected particles also drift with the area's wind (group 2), sampled
// where they were: wind * dt * noise of their square metre, plus each gust
// they are inside, (radius - d) / radius * strength away from its centre every
// 60th of a second, d the largest axis distance; then the whole is turned
// about the vertical and tilted by up to half the wind's range, by the noise.
#include <odyssey_particle_records>

struct SimParams {
  // x dt, y mass * 9.81, z flags
  step: vec4<f32>,
  // xyz emitter position, w motion-blur fraction
  position: vec4<f32>,
  // xyz emitter position last step, w |1 - dt|
  previous: vec4<f32>,
  // rotation from last step's emitter orientation to this one
  deltaRotation: vec4<f32>,
  // w particle life
  life: vec4<f32>,
  // xyz distance the owning object moved, w particleRot
  objectDelta: vec4<f32>,
  // xyz distance the emitter moved
  partDelta: vec4<f32>,
  // x fps, y first frame, z last frame, w random seed
  sheet: vec4<f32>,
  // x bounceCo, y extra lift off the face when resting (chunk size),
  // zw weather wrap centre (camera XY)
  bounce: vec4<f32>,
};

@group(0) @binding(0) var<storage, read> steps: array<SimParams>;
// x step, y first slot in the buffer, z slots to step, w the first one's place in the emitter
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
const SIM_LOOP: u32 = 128u;
const SIM_SHEET_LOOP: u32 = 256u;
const SIM_BOUNCE: u32 = 512u;
const SIM_WEATHER: u32 = 1024u;
const SIM_WIND: u32 = 2048u;
const SIM_FRAME_RANDOM: u32 = 4096u;
const SIM_FRAME_ANY: u32 = 8192u;
const MAX_POINT_WINDS: u32 = 16u;

struct AreaWind {
  // x gust count, y turn and z tilt range (radians)
  count: vec4<f32>,
  // xyz centre, w radius
  sources: array<vec4<f32>, 16>,
  // x strength
  strengths: array<vec4<f32>, 16>,
  // xyz metres a second
  wind: vec4<f32>,
  noise: array<vec4<f32>, 64>,
};
@group(2) @binding(0) var<uniform> areaWind: AreaWind;

fn point_wind(pos: vec3<f32>) -> vec3<f32> {
  var result = vec3<f32>(0.0);
  let count = min(u32(areaWind.count.x), MAX_POINT_WINDS);
  for (var i = 0u; i < count; i++) {
    let src = areaWind.sources[i];
    let delta = pos - src.xyz;
    let d = max(max(abs(delta.x), abs(delta.y)), abs(delta.z));
    let len = length(delta);
    if (d < src.w && len > 1e-8) {
      result += delta * (((src.w - d) / src.w) * areaWind.strengths[i].x / len);
    }
  }
  return result;
}

fn wind_noise(row: u32, column: u32) -> f32 {
  let cell = row * 16u + column;
  return areaWind.noise[cell / 4u][cell % 4u];
}

/// How far the wind carries something at `pos` in `dt` seconds.
fn area_wind(pos: vec3<f32>, dt: f32) -> vec3<f32> {
  let cell = vec2<u32>(abs(vec2<i32>(trunc(pos.xy)) * 4)) % vec2<u32>(16u);
  let noise = wind_noise(cell.x, cell.y);
  let v = areaWind.wind.xyz * (dt * noise) + point_wind(pos) * (dt * 60.0);
  let turn = round((noise - 0.5) * areaWind.count.y / WIND_TURN_STEP) * WIND_TURN_STEP;
  let tilt = round((wind_noise(cell.y, cell.x) - 0.5) * areaWind.count.z / WIND_TURN_STEP) * WIND_TURN_STEP;
  let q = vec4<f32>(cos(turn) * sin(tilt), sin(turn) * sin(tilt), sin(turn) * cos(tilt), cos(turn) * cos(tilt));
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}
const WIND_TURN_STEP: f32 = 0.19634954;
const WEATHER_HALF: f32 = 5.0;

// One axis of the weather wrap: offset from the centre folded into about
// [-half, half] the way C fmod truncates.
fn weather_fold(offset: f32) -> f32 {
  let d = offset + WEATHER_HALF;
  let period = WEATHER_HALF * 2.0;
  return select((d % period) - WEATHER_HALF, (d % period) + WEATHER_HALF, d < 0.0);
}
const STATE_ALIVE: f32 = 1.0;
const STATE_RESTING: f32 = 3.0;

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

// The turn taking +Z onto unit n by the shortest way.
fn arc_from_z(n: vec3<f32>) -> vec4<f32> {
  if (n.z < -0.99999) { return vec4<f32>(1.0, 0.0, 0.0, 0.0); }
  return normalize(vec4<f32>(-n.y, n.x, 0.0, 1.0 + n.z));
}

// Bounce a particle that hit the walkmesh moving from `start` to its position.
fn bounce_walkmesh(p: ptr<function, Particle>, start: vec3<f32>, dt: f32) {
  let d = (*p).position.xyz - start;
  if (dot(d, d) < 1e-12) { return; }
  let hit = trace_walkmesh(start, d);
  if (hit.x > 1.0) { return; }
  let n = hit.yzw;
  let contact = start + d * hit.x;
  let vel = (*p).velocity.xyz;
  var v = vec3<f32>(0.0);
  let bounceCo = steps[job].bounce.x;
  if (bounceCo != 0.0) {
    v = (vel - 2.0 * dot(vel, n) * n) * 0.75;
    v.z = v.z * clamp(0.033 / max(dt, 1e-6), 0.5, 1.0) * bounceCo;
  }
  (*p).velocity = vec4<f32>(v, 0.0);
  if (dot(v, v) < 0.5) {
    (*p).position = vec4<f32>(contact + n * (0.02 + steps[job].bounce.y), (*p).position.w);
    (*p).rotation = arc_from_z(n);
    (*p).inherit.w = STATE_RESTING;
    return;
  }
  (*p).position = vec4<f32>(contact + n * BOUNCE_LIFT, (*p).position.w);
}

fn random01(slot: u32) -> f32 {
  var h = slot * 747796405u + bitcast<u32>(steps[job].sheet.w);
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  h = (h >> 22u) ^ h;
  return f32(h >> 8u) / 16777216.0;
}

// Step the sheet frame once the age is a frame past the clock. Ordered sheets
// set the clock to frame / fps, counted from frame 0 of the whole sheet;
// random-start sheets set it to the age and wrap either way.
fn step_sheet(p: ptr<function, Particle>, flags: u32, life: f32, slot: u32) {
  let fps = steps[job].sheet.x;
  let start = steps[job].sheet.y;
  let end = steps[job].sheet.z;
  if (fps <= 0.0 || start == end) { return; }
  let interval = 1.0 / fps;
  let since = (*p).position.w - (*p).spin.y;
  if (since < interval) { return; }
  let wraps = (flags & SIM_FRAME_RANDOM) != 0u;
  let first = round(start);
  let last = round(end);
  let span = abs(last - first) + 1.0;
  var number = (*p).tail.w;
  if ((flags & SIM_FRAME_ANY) != 0u) {
    number = floor(random01(slot) * span);
  } else {
    let count = max(1.0, floor(since / interval));
    if (start <= end) {
      number = number + count;
      if (number > last) {
        if (wraps) { number = number - ceil((number - last) / span) * span; }
        else { number = select(last, first, (flags & SIM_SHEET_LOOP) != 0u); }
      }
    } else {
      number = number - count;
      if (wraps) {
        if (number < last) { number = number + ceil((last - number) / span) * span; }
      } else {
        number = max(number, first);
      }
    }
  }
  (*p).tail.w = number;
  if (life < 0.0) { (*p).position.w = 0.0; }
  (*p).spin.y = select(number * interval, (*p).position.w, wraps);
}

fn move_particle(p: ptr<function, Particle>, flags: u32, dt: f32) {
  let start = (*p).position.xyz;
  var pos = start;
  var vel = (*p).velocity.xyz;
  var tail = (*p).tail.xyz;
  if ((flags & SIM_INHERIT) != 0u) {
    if ((flags & SIM_ROTATE_INHERIT) != 0u) {
      pos = quat_rotate(steps[job].deltaRotation, pos - steps[job].previous.xyz) + steps[job].position.xyz;
      vel = quat_rotate(steps[job].deltaRotation, vel);
    } else {
      pos = pos + (steps[job].position.xyz - steps[job].previous.xyz);
    }
  }
  if ((flags & SIM_INHERIT_LOCAL) != 0u) {
    pos = pos + steps[job].objectDelta.xyz;
    tail = tail + steps[job].objectDelta.xyz;
  }
  if ((flags & SIM_INHERIT_PART) != 0u) {
    pos = pos + steps[job].partDelta.xyz;
    tail = tail + steps[job].partDelta.xyz;
  }

  let before = pos;
  pos = pos + vel * dt;
  if ((flags & SIM_INHERIT_VEL) != 0u) {
    let inherit = (*p).inherit.xyz;
    pos = pos + inherit * dt;
    (*p).inherit = vec4<f32>(inherit * steps[job].previous.w, (*p).inherit.w);
  }
  if ((flags & SIM_WIND) != 0u) { pos = pos + area_wind(before, dt); }
  vel.z = vel.z - steps[job].step.y * dt;
  (*p).position = vec4<f32>(pos, (*p).position.w);
  (*p).velocity = vec4<f32>(vel, 0.0);
  if ((flags & SIM_BOUNCE) != 0u) { bounce_walkmesh(p, start, dt); }
  if ((flags & SIM_WEATHER) != 0u) {
    let center = steps[job].bounce.zw;
    let at = (*p).position.xy;
    let wrapped = center + vec2<f32>(weather_fold(at.x - center.x), weather_fold(at.y - center.y));
    tail = vec3<f32>(tail.xy + (wrapped - at), tail.z);
    (*p).position = vec4<f32>(wrapped, (*p).position.zw);
  }
  (*p).tail = vec4<f32>(tail, (*p).tail.w);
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
    p.inherit.w = STATE_ALIVE;
    particles[i] = p;
    return;
  }
  let dt = steps[job].step.x;
  let flags = u32(steps[job].step.z);
  let life = steps[job].life.w;
  var age = p.position.w;
  if ((flags & SIM_SINGLE) != 0u) {
    age = age + dt;
    if (life > 0.0 && age > life && (flags & SIM_LOOP) != 0u) { age = 0.0; }
  } else if (life >= 0.0 && age >= life) {
    p.position.w = 0.0;
    p.inherit.w = 0.0;
    particles[i] = p;
    return;
  } else {
    age = age + dt;
  }
  p.position.w = age;
  if ((flags & SIM_MOTION_BLUR) != 0u) {
    p.tail = vec4<f32>(mix(p.tail.xyz, p.position.xyz, steps[job].position.w), p.tail.w);
  }
  p.spin.x = p.spin.x + steps[job].objectDelta.w * dt;
  if (state < 2.5) { move_particle(&p, flags, dt); }
  step_sheet(&p, flags, life, task.w + local);
  particles[i] = p;
}
