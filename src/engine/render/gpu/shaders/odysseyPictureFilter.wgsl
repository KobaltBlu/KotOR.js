// Machinima picture filter, drawn over a copy of the finished scene and
// under the letterbox, the screen fades and the HUD.
//
// blur_x / blur_y: a gaussian, sized by the picture's height so every output
//                  size looks alike.
// grade:           colour fringe, sharpen, exposure, white balance, contrast,
//                  saturation, colour wash, faded blacks, colour tables,
//                  scan lines, vignette and grain, in that order.
//
// The scene holds display values, so the grade works on those.

struct Params {
  // x exposure (stops), y contrast, z saturation, w temperature
  tone: vec4<f32>,
  // x tint, y faded blacks, z vignette, w grain
  film: vec4<f32>,
  // rgb wash colour, w wash amount
  wash: vec4<f32>,
  // x sharpen, y scan lines, z colour fringe, w time in seconds
  lens: vec4<f32>,
  // xy picture size in pixels, zw the part of it the letterbox leaves (0..1)
  frame: vec4<f32>,
  // x blur sigma in pixels, yz how much of each colour table
  blur: vec4<f32>,
};

@group(0) @binding(0) var scene: texture_2d<f32>;
@group(0) @binding(1) var sceneSampler: sampler;
@group(0) @binding(2) var<uniform> params: Params;
@group(0) @binding(3) var lutA: texture_3d<f32>;
@group(0) @binding(4) var lutB: texture_3d<f32>;

const LUMA = vec3<f32>(0.299, 0.587, 0.114);
const BLUR_TAPS = 16;

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
  let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  return vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
}

fn sample_scene(uv: vec2<f32>) -> vec3<f32> {
  return clamp(textureSampleLevel(scene, sceneSampler, uv, 0.0).rgb, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn blur(position: vec4<f32>, axis: vec2<f32>) -> vec4<f32> {
  let uv = position.xy / params.frame.xy;
  // Three sigmas each way.
  let spread = 3.0 / f32(BLUR_TAPS);
  let stride = axis * params.blur.x * spread / params.frame.xy;
  var sum = sample_scene(uv);
  var total = 1.0;
  for (var i = 1; i <= BLUR_TAPS; i++) {
    let x = f32(i) * spread;
    let weight = exp(-0.5 * x * x);
    sum += (sample_scene(uv + stride * f32(i)) + sample_scene(uv - stride * f32(i))) * weight;
    total += weight * 2.0;
  }
  return vec4<f32>(sum / total, 1.0);
}

@fragment
fn blur_x(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  return blur(position, vec2<f32>(1.0, 0.0));
}

@fragment
fn blur_y(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  return blur(position, vec2<f32>(0.0, 1.0));
}

// 0..1 from a cell and a frame number, the same on every device.
fn hash(cell: vec2<u32>, frame: u32) -> f32 {
  var n = (cell.x * 1597334677u) ^ (cell.y * 3812015801u) ^ (frame * 2798796415u);
  n = (n ^ (n >> 15u)) * 2246822519u;
  n = (n ^ (n >> 13u)) * 3266489917u;
  return f32((n ^ (n >> 16u)) & 0xffffu) / 65535.0;
}

// The table's colour for `rgb`, whose first and last points sit in the middle of
// the outermost texels.
fn table(lut: texture_3d<f32>, rgb: vec3<f32>) -> vec3<f32> {
  let size = f32(textureDimensions(lut).x);
  return textureSampleLevel(lut, sceneSampler, (rgb * (size - 1.0) + 0.5) / size, 0.0).rgb;
}

@fragment
fn grade(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let size = params.frame.xy;
  let uv = position.xy / size;
  // One pixel of a 1080-line picture.
  let unit = max(1.0, size.y / 1080.0);

  var rgb = sample_scene(uv);
  let fringe = params.lens.z;
  if (fringe > 0.0) {
    let shift = (uv - 0.5) * fringe * 0.012;
    rgb.r = sample_scene(uv + shift).r;
    rgb.b = sample_scene(uv - shift).b;
  }
  let sharpen = params.lens.x;
  if (sharpen > 0.0) {
    let px = vec2<f32>(unit) / size;
    let around = (sample_scene(uv + vec2<f32>(px.x, 0.0)) + sample_scene(uv - vec2<f32>(px.x, 0.0))
      + sample_scene(uv + vec2<f32>(0.0, px.y)) + sample_scene(uv - vec2<f32>(0.0, px.y))) * 0.25;
    rgb = max(rgb + (rgb - around) * sharpen * 1.5, vec3<f32>(0.0));
  }

  // A stop doubles the light, which is 2^(1/2.2) in display values.
  rgb *= exp2(params.tone.x / 2.2);
  let warm = params.tone.w * 0.18;
  rgb *= vec3<f32>(1.0 + warm, 1.0 - params.film.x * 0.14, 1.0 - warm);
  rgb = max((rgb - 0.5) * (1.0 + params.tone.y) + 0.5, vec3<f32>(0.0));
  rgb = max(mix(vec3<f32>(dot(rgb, LUMA)), rgb, 1.0 + params.tone.z), vec3<f32>(0.0));
  rgb = mix(rgb, dot(rgb, LUMA) * params.wash.rgb, params.wash.w);
  rgb = mix(rgb, min(rgb, vec3<f32>(1.0)) * 0.78 + 0.13, params.film.y);

  let tables = params.blur.yz;
  if (tables.x + tables.y > 0.0) {
    let graded = min(rgb, vec3<f32>(1.0));
    rgb = max(graded + (table(lutA, graded) - graded) * tables.x + (table(lutB, graded) - graded) * tables.y, vec3<f32>(0.0));
  }

  let lines = params.lens.y;
  if (lines > 0.0) {
    let wave = 0.5 + 0.5 * cos(uv.y * 240.0 * 6.2831853);
    let flicker = 0.5 + 0.5 * sin(params.lens.w * 37.0);
    rgb *= 1.0 - lines * (0.4 * wave + 0.05 * flicker);
  }
  let vignette = params.film.z;
  if (vignette > 0.0) {
    // 0 in the middle, 1 in the corners of what the letterbox leaves.
    let r = length((uv - 0.5) * 2.0 / params.frame.zw) * 0.70710678;
    rgb *= 1.0 - vignette * 0.85 * smoothstep(0.35, 1.05, r);
  }
  let grain = params.film.w;
  if (grain > 0.0) {
    // A new pattern 24 times a second, like film.
    let noise = hash(vec2<u32>(position.xy / unit), u32(max(params.lens.w, 0.0) * 24.0));
    rgb += (noise - 0.5) * grain * 0.25;
  }
  return vec4<f32>(clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0)), 1.0);
}
