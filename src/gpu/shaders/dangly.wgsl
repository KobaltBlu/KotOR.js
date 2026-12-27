// Dangly mesh simulation: one invocation per vertex, every queued mesh in one
// dispatch. Each vertex is carried
// along with the mesh's motion since last frame (rotation + origin delta),
// springs back toward rest, takes wind, and is clamped to its travel limit.
// Writes position + normal (6 floats) into the shared deformed-vertex output.
struct Job {
  // x vertex count, y first output vertex, z mode (0 hold, 1 step, 2 reset),
  // w first vertex in `state`.
  counts: vec4<u32>,
  deltaQuat: vec4<f32>,
  // xyz parent delta, w dt.
  parentDelta: vec4<f32>,
  wind: vec4<f32>,
  // x displacement, y tightness, z period.
  springs: vec4<f32>,
};

struct Vertex {
  rest: vec4<f32>,   // xyz rest position, w constraint weight (0..255)
  normal: vec4<f32>,
  pos: vec4<f32>,
  vel: vec4<f32>,
};

@group(0) @binding(0) var<storage, read> jobs: array<Job>;
// Every mesh's vertices, a mesh after the other.
@group(0) @binding(1) var<storage, read_write> state: array<Vertex>;
@group(0) @binding(2) var<storage, read_write> deformed: array<f32>;
// What each workgroup does: x its job, y its first vertex.
@group(0) @binding(3) var<storage, read> tasks: array<vec2<u32>>;

fn rotate(q: vec4<f32>, v: vec3<f32>) -> vec3<f32> {
  let t = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}

@compute @workgroup_size(64)
fn cs_main(@builtin(workgroup_id) group: vec3<u32>, @builtin(local_invocation_index) local: u32) {
  let task = tasks[group.x];
  let job = jobs[task.x];
  let v = task.y + local;
  if (v >= job.counts.x) { return; }
  let at = job.counts.w + v;
  var s = state[at];
  let rest = s.rest.xyz;
  let w = s.rest.w;
  let mode = job.counts.z;
  var p = s.pos.xyz;
  var vel = s.vel.xyz;

  if (w <= 0.0) {
    p = rest;
    vel = vec3<f32>(0.0);
  } else if (mode == 2u) {
    // Back in place after a jump, still swinging as it was.
    p = rest;
  } else if (mode == 1u) {
    let dt = job.parentDelta.w;
    p = rotate(job.deltaQuat, p) + job.parentDelta.xyz;
    vel = rotate(job.deltaQuat, vel);
    let limit = (1.0 - w * (1.0 / 255.0)) * job.springs.x;
    if (limit < 1e-7) {
      p = rest;
      vel = vec3<f32>(0.0);
    } else {
      let k = job.springs.y * 0.5 * dt * w;
      let damp = job.springs.z * 1.5 * dt;
      vel = vel + (rest - p) * k - vel * damp;
      let next = p + vel * dt + job.wind.xyz * limit;
      p = clamp(next, rest - vec3<f32>(limit), rest + vec3<f32>(limit));
    }
  }

  s.pos = vec4<f32>(p, 0.0);
  s.vel = vec4<f32>(vel, 0.0);
  state[at] = s;
  let o = (job.counts.y + v) * 6u;
  deformed[o] = p.x; deformed[o + 1u] = p.y; deformed[o + 2u] = p.z;
  deformed[o + 3u] = s.normal.x; deformed[o + 4u] = s.normal.y; deformed[o + 5u] = s.normal.z;
}
