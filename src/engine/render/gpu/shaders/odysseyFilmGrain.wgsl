// Film grain, drawn over a copy of the finished scene and under the bars, the
// screen fades and the HUD.
//
// After the 35mm colour stock of late 1970s space adventures: soft clumps
// rather than sharp pixels, mostly light and dark with a little colour, the
// blue layer coarsest. It shows most in the darker mid tones, while clear
// highlights and true black stay clean. The scene holds display values.

struct Params {
  // xy where this frame's pattern starts, z cosine and w sine of how it is turned
  pattern: vec4<f32>,
  // x grain size in pixels, y strength (deviation at its strongest), z frame number
  grain: vec4<f32>,
};

@group(0) @binding(0) var scene: texture_2d<f32>;
@group(0) @binding(1) var<uniform> params: Params;

const LUMA = vec3<f32>(0.299, 0.587, 0.114);
// Clumps: how much larger than the grain they are, and their share of the pattern.
const CLUMP_SIZE = 2.6;
const CLUMP_SHARE = 0.45;
// How far the three colour layers differ from one another.
const COLOR_SHARE = 0.3;
const LAYERS = vec3<f32>(1.0, 0.9, 1.3);

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
  let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  return vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
}

fn stir(from_: vec4<u32>) -> vec4<u32> {
  var v = from_;
  v.x += v.y * v.w;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v.w += v.y * v.z;
  return v;
}

// Four independent values for a cell, each with a mean of 0 and a deviation of 1.
fn cell_noise(cell: vec2<i32>, seed: u32) -> vec4<f32> {
  var v = vec4<u32>(vec2<u32>(cell), seed, 0x9e3779b9u) * 1664525u + 1013904223u;
  v = stir(v);
  v = v ^ (v >> vec4<u32>(16u));
  v = stir(v);
  return (vec4<f32>(v >> vec4<u32>(8u)) / 8388608.0 - 1.0) * 1.7320508;
}

// Smooth noise that is as strong between the cells as on them, so they never show.
fn smooth_noise(at: vec2<f32>, seed: u32) -> vec4<f32> {
  let base = floor(at);
  let f = at - base;
  let u = f * f * (3.0 - 2.0 * f);
  let c = vec2<i32>(base);
  let w = vec4<f32>((1.0 - u.x) * (1.0 - u.y), u.x * (1.0 - u.y), (1.0 - u.x) * u.y, u.x * u.y);
  let sum = cell_noise(c, seed) * w.x + cell_noise(c + vec2<i32>(1, 0), seed) * w.y
    + cell_noise(c + vec2<i32>(0, 1), seed) * w.z + cell_noise(c + vec2<i32>(1, 1), seed) * w.w;
  return sum / length(w);
}

@fragment
fn fs_grain(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let source = textureLoad(scene, vec2<i32>(position.xy), 0);
  let rgb = clamp(source.rgb, vec3<f32>(0.0), vec3<f32>(1.0));

  let turn = params.pattern.zw;
  let at = vec2<f32>(position.x * turn.x - position.y * turn.y, position.x * turn.y + position.y * turn.x) / params.grain.x + params.pattern.xy;
  let seed = u32(params.grain.z) * 2u;
  let fine = smooth_noise(at, seed);
  let clumps = smooth_noise(at / CLUMP_SIZE, seed + 1u);
  let noise = (fine + clumps * CLUMP_SHARE) / sqrt(1.0 + CLUMP_SHARE * CLUMP_SHARE);
  let layers = mix(vec3<f32>(noise.w), noise.xyz * LAYERS, COLOR_SHARE);

  // 1 at two fifths of the way up, falling to nothing at black and white.
  let light = dot(rgb, LUMA);
  let shown = pow(light, 0.65) * (1.0 - light) * 3.023;
  return vec4<f32>(clamp(rgb + layers * shown * params.grain.y, vec3<f32>(0.0), vec3<f32>(1.0)), source.a);
}
