// Temporal anti-aliasing (Enhanced Graphics). Each frame is rendered with a
// different sub-pixel offset; this pass blends it with the accumulated
// history, reprojected through the opaque depth and last frame's camera, or
// by the motion vectors where something moved on its own (animated, skinned
// and dangly meshes, swaying grass).
//
// Kept steady on a still scene by construction:
// - The frame's colour is rebuilt at the pixel centre from the 3x3 around
//   it, weighted by where the offset put each sample, so fine detail (cracks,
//   shadow edges, distant geometry) does not change with the offset.
// - History is clipped toward that colour, into the spread of the colours
//   around the pixel (mean +- deviation, in YCoCg), so what moved or was
//   uncovered does not ghost but a steady pixel is left alone.
// - The blend of the two is weighted by 1 / (1 + luma), so one bright frame
//   does not swing the HDR average.
// - Motion is taken from the nearest surface around the pixel, so the edge of
//   something moving in front travels with it instead of trailing it.
//
// Writes the result to the scene (location 0) and the next history (1).

// How many deviations around the mean the history may sit before it is
// clipped. Wide enough that a line a pixel thin, which the offset sometimes
// misses in the 3x3, keeps its history; min / max still bound it.
const TAA_CLIP_DEVIATIONS = 2.5;

struct Uniforms {
  inverseViewProjection: mat4x4<f32>,
  previousViewProjection: mat4x4<f32>,
  // width, height, 1 / width, 1 / height.
  viewport: vec4<f32>,
  // x share of the current frame, y 1 = no usable history, z depth clear value,
  // w 1 = motion vectors were drawn this frame.
  params: vec4<f32>,
  // xy this frame's offset in pixels (the scene moved by it, y down).
  jitter: vec4<f32>,
};

@group(0) @binding(0) var currentTexture: texture_2d<f32>;
@group(0) @binding(1) var historyTexture: texture_2d<f32>;
@group(0) @binding(2) var depthTexture: texture_depth_2d;
@group(0) @binding(3) var historySampler: sampler;
@group(0) @binding(4) var<uniform> u: Uniforms;
// Renderer MOTION_FORMAT: rg (uv now - uv last frame) x b, b the share of
// the pixel something moving drew (0 elsewhere).
@group(0) @binding(5) var motionTexture: texture_2d<f32>;

struct FragmentOutput {
  @location(0) color: vec4<f32>,
  @location(1) history: vec4<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vertex: u32) -> @builtin(position) vec4<f32> {
  let uv = vec2<f32>(f32((vertex << 1u) & 2u), f32(vertex & 2u));
  return vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
}

fn to_ycocg(c: vec3<f32>) -> vec3<f32> {
  return vec3<f32>(
    0.25 * c.r + 0.5 * c.g + 0.25 * c.b,
    0.5 * c.r - 0.5 * c.b,
    -0.25 * c.r + 0.5 * c.g - 0.25 * c.b,
  );
}

fn from_ycocg(c: vec3<f32>) -> vec3<f32> {
  return vec3<f32>(c.x + c.y - c.z, c.x + c.z, c.x - c.y - c.z);
}

fn luma(c: vec3<f32>) -> f32 {
  return dot(c, vec3<f32>(0.25, 0.5, 0.25));
}

// Moves `history` toward `anchor` until it lies in the box [lo, hi].
fn clip_to_box(history: vec3<f32>, anchor: vec3<f32>, lo: vec3<f32>, hi: vec3<f32>) -> vec3<f32> {
  let center = 0.5 * (hi + lo);
  let extent = max(0.5 * (hi - lo), vec3<f32>(1e-5));
  let toHistory = history - clamp(anchor, lo, hi);
  let start = clamp(anchor, lo, hi) - center;
  // The furthest the ray from the anchor toward the history stays inside.
  var t = 1.0;
  for (var i = 0; i < 3; i++) {
    let d = toHistory[i];
    if (abs(d) > 1e-6) {
      let bound = select(-extent[i], extent[i], d > 0.0);
      t = min(t, max((bound - start[i]) / d, 0.0));
    }
  }
  return clamp(anchor, lo, hi) + toHistory * t;
}

// Where this pixel's surface was on screen last frame (uv), from its depth.
fn previous_uv(pixel: vec2<i32>, uv: vec2<f32>) -> vec2<f32> {
  let depth = textureLoad(depthTexture, pixel, 0);
  let ndc = vec4<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, depth, 1.0);
  let world = u.inverseViewProjection * ndc;
  let previous = u.previousViewProjection * vec4<f32>(world.xyz / world.w, 1.0);
  let p = previous.xy / previous.w;
  return vec2<f32>(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
}

// Whether depth a is nearer the camera than b (reversed depth clears to 0).
fn nearer(a: f32, b: f32) -> bool {
  return select((a < b), (a > b), (u.params.z < 0.5));
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> FragmentOutput {
  let pixel = vec2<i32>(position.xy);
  let size = vec2<i32>(u.viewport.xy);
  let current = textureLoad(currentTexture, pixel, 0);
  let uv = position.xy * u.viewport.zw;
  // Nearest of the pixel and its four diagonals (a cross catches edges at a
  // little over half the loads of the full 3x3).
  var nearest = pixel;
  var nearestDepth = textureLoad(depthTexture, pixel, 0);
  for (var i = 0; i < 4; i++) {
    let corner = vec2<i32>(select(-1, 1, (i & 1) == 1), select(-1, 1, i >= 2));
    let p = clamp(pixel + corner, vec2<i32>(0), size - vec2<i32>(1));
    let d = textureLoad(depthTexture, p, 0);
    if (nearer(d, nearestDepth)) {
      nearestDepth = d;
      nearest = p;
    }
  }
  let nearestUv = (vec2<f32>(nearest) + vec2<f32>(0.5)) * u.viewport.zw;
  var velocity = nearestUv - previous_uv(nearest, nearestUv);
  if (u.params.w > 0.5) {
    let moved = textureLoad(motionTexture, nearest, 0);
    if (moved.b > 0.5) { velocity = moved.xy / moved.b; }
  }
  let previousUv = uv - velocity;
  // Sampled before any branch (uniform control flow).
  let history = textureSampleLevel(historyTexture, historySampler, previousUv, 0.0).rgb;

  var lo = vec3<f32>(1e9);
  var hi = vec3<f32>(-1e9);
  var m1 = vec3<f32>(0.0);
  var m2 = vec3<f32>(0.0);
  var sum = vec3<f32>(0.0);
  var weight = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let p = clamp(pixel + vec2<i32>(x, y), vec2<i32>(0), size - vec2<i32>(1));
      let rgb = textureLoad(currentTexture, p, 0).rgb;
      let c = to_ycocg(rgb);
      lo = min(lo, c);
      hi = max(hi, c);
      m1 += c;
      m2 += c * c;
      // This neighbour holds the scene at (x, y) - jitter from the centre.
      let d = vec2<f32>(f32(x), f32(y)) - u.jitter.xy;
      let w = exp(-2.29 * dot(d, d));
      sum += rgb * w;
      weight += w;
    }
  }
  let filtered = sum / max(weight, 1e-6);
  let mean = m1 / 9.0;
  let deviation = sqrt(max(m2 / 9.0 - mean * mean, vec3<f32>(0.0)));
  let boxLo = max(lo, mean - deviation * TAA_CLIP_DEVIATIONS);
  let boxHi = min(hi, mean + deviation * TAA_CLIP_DEVIATIONS);

  let offscreen = any(previousUv < vec2<f32>(0.0)) || any(previousUv > vec2<f32>(1.0));
  var out: FragmentOutput;
  if (u.params.y > 0.5 || offscreen) {
    out.color = current;
    out.history = vec4<f32>(current.rgb, 1.0);
    return out;
  }
  let clipped = from_ycocg(clip_to_box(to_ycocg(history), to_ycocg(filtered), boxLo, boxHi));
  // Moving surfaces lean on the current frame (less smear).
  let motion = length((previousUv - uv) * u.viewport.xy);
  let share = clamp(u.params.x + motion * 0.02, u.params.x, 0.5);
  let wc = share / (1.0 + luma(filtered));
  let wh = (1.0 - share) / (1.0 + luma(clipped));
  let rgb = (filtered * wc + clipped * wh) / max(wc + wh, 1e-6);
  out.color = vec4<f32>(rgb, current.a);
  out.history = vec4<f32>(rgb, 1.0);
  return out;
}
