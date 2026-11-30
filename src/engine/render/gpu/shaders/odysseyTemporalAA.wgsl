// Temporal anti-aliasing (Enhanced Graphics). Each frame is rendered with a
// different sub-pixel offset; this pass blends it with the accumulated
// history, reprojected through the opaque depth and last frame's camera.
// History is clamped to the colours around the pixel this frame (in YCoCg),
// so what moved or was uncovered does not ghost.
//
// Writes the result to the scene (location 0) and the next history (1).

struct Uniforms {
  inverseViewProjection: mat4x4<f32>,
  previousViewProjection: mat4x4<f32>,
  // width, height, 1 / width, 1 / height.
  viewport: vec4<f32>,
  // x share of the current frame, y 1 = no usable history, z depth clear value.
  params: vec4<f32>,
};

@group(0) @binding(0) var currentTexture: texture_2d<f32>;
@group(0) @binding(1) var historyTexture: texture_2d<f32>;
@group(0) @binding(2) var depthTexture: texture_depth_2d;
@group(0) @binding(3) var historySampler: sampler;
@group(0) @binding(4) var<uniform> u: Uniforms;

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

// Where this pixel's surface was on screen last frame (uv), from its depth.
fn previous_uv(pixel: vec2<i32>, uv: vec2<f32>) -> vec2<f32> {
  let depth = textureLoad(depthTexture, pixel, 0);
  let ndc = vec4<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, depth, 1.0);
  let world = u.inverseViewProjection * ndc;
  let previous = u.previousViewProjection * vec4<f32>(world.xyz / world.w, 1.0);
  let p = previous.xy / previous.w;
  return vec2<f32>(p.x * 0.5 + 0.5, 0.5 - p.y * 0.5);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> FragmentOutput {
  let pixel = vec2<i32>(position.xy);
  let size = vec2<i32>(u.viewport.xy);
  let current = textureLoad(currentTexture, pixel, 0);
  let uv = position.xy * u.viewport.zw;
  let previousUv = previous_uv(pixel, uv);
  // Sampled before any branch (uniform control flow).
  let history = textureSampleLevel(historyTexture, historySampler, previousUv, 0.0).rgb;

  var lo = vec3<f32>(1e9);
  var hi = vec3<f32>(-1e9);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let p = clamp(pixel + vec2<i32>(x, y), vec2<i32>(0), size - vec2<i32>(1));
      let c = to_ycocg(textureLoad(currentTexture, p, 0).rgb);
      lo = min(lo, c);
      hi = max(hi, c);
    }
  }

  let offscreen = any(previousUv < vec2<f32>(0.0)) || any(previousUv > vec2<f32>(1.0));
  var out: FragmentOutput;
  if (u.params.y > 0.5 || offscreen) {
    out.color = current;
    out.history = vec4<f32>(current.rgb, 1.0);
    return out;
  }
  let clamped = from_ycocg(clamp(to_ycocg(history), lo, hi));
  // Moving surfaces lean on the current frame (less smear).
  let motion = length((previousUv - uv) * u.viewport.xy);
  let share = clamp(u.params.x + motion * 0.02, u.params.x, 0.5);
  let rgb = mix(clamped, current.rgb, share);
  out.color = vec4<f32>(rgb, current.a);
  out.history = vec4<f32>(rgb, 1.0);
  return out;
}
