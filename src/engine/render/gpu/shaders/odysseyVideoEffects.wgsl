// Odyssey video effects (EnableVideoEffect), drawn over a copy of the scene:
//
// film:  additive film noise (filmnoisetex tiled ×7.5, scrolling) and the
//        saturation / modulation grade (luma weights 0.3086 / 0.6094 / 0.082).
// dream: clairvoyance warp by the distortion texture (full mode ×1.35).
// fury:  warp, then keep the scene where the fury overlay's alpha passes 0.5
//        and add the overlay's colour, all blended over the scene by that
//        alpha (a clear overlay leaves the scene as it was).

struct Params {
  // x saturation, y noise tile, z time, w flags (1 noise, 2 grade)
  film: vec4<f32>,
  // rgb modulation, w how much of the effect shows (1 all)
  modulation: vec4<f32>,
  // x dream scale, y fury scale, z fury alpha bias
  warp: vec4<f32>,
  // xy scene size
  viewport: vec4<f32>,
};

@group(0) @binding(0) var scene: texture_2d<f32>;
@group(0) @binding(1) var noiseMap: texture_2d<f32>;
@group(0) @binding(2) var distortionMap: texture_2d<f32>;
@group(0) @binding(3) var furyMap: texture_2d<f32>;
@group(0) @binding(4) var repeatSampler: sampler;
@group(0) @binding(5) var clampSampler: sampler;
@group(0) @binding(6) var<uniform> params: Params;

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
  let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  return vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
}

fn screen_uv(position: vec4<f32>) -> vec2<f32> {
  return position.xy / params.viewport.xy;
}

fn warp_offset(uv: vec2<f32>, scale: f32) -> vec2<f32> {
  let dist = textureSampleLevel(distortionMap, repeatSampler, uv, 0.0).rg;
  return (dist - 0.5) * 2.0 * scale;
}

@fragment
fn film(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let uv = screen_uv(position);
  let source = textureSampleLevel(scene, clampSampler, uv, 0.0);
  var rgb = source.rgb;
  let flags = u32(params.film.w);
  if ((flags & 1u) != 0u) {
    // The scene's v runs down; the noise scrolls up the screen like retail's GL texcoords.
    let noiseUv = vec2<f32>(uv.x * params.film.y, (1.0 - uv.y) * params.film.y + params.film.z * 0.15);
    rgb += textureSampleLevel(noiseMap, repeatSampler, noiseUv, 0.0).rgb;
  }
  if ((flags & 2u) != 0u) {
    let grey = vec3<f32>(dot(vec3<f32>(0.3086, 0.6094, 0.082), rgb));
    rgb = params.modulation.rgb * (grey + params.film.x * (rgb - grey));
  }
  return vec4<f32>(mix(source.rgb, rgb, params.modulation.w), source.a);
}

@fragment
fn dream(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let uv = screen_uv(position);
  return textureSampleLevel(scene, clampSampler, uv + warp_offset(uv, params.warp.x), 0.0);
}

@fragment
fn fury(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let uv = screen_uv(position);
  var offset = vec2<f32>(0.0);
  if (params.warp.y > 0.0) { offset = warp_offset(uv, params.warp.y); }
  let warped = textureSampleLevel(scene, clampSampler, uv + offset, 0.0).rgb;
  let overlay = textureSampleLevel(furyMap, clampSampler, uv, 0.0);
  let keep = step(0.500001, overlay.a + params.warp.z);
  let rgb = min(warped * keep + overlay.rgb, vec3<f32>(1.0));
  let source = textureSampleLevel(scene, clampSampler, uv, 0.0).rgb;
  return vec4<f32>(mix(source, rgb, overlay.a * params.modulation.w), 1.0);
}
