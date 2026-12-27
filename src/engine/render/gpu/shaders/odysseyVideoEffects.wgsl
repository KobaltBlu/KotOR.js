// Odyssey video effects (EnableVideoEffect), drawn over a copy of the scene:
//
// film:  additive film noise (thin lines across the screen, new every frame) and the
//        saturation / modulation grade (luma weights 0.3086 / 0.6094 / 0.082).
// shrink:  the scene at 128x128, for the overlay to bend.
// overlay: clairvoyance and fury. The small scene bent by the moving rings,
//          kept where the pattern's alpha passes 0.5 once biased, with the
//          pattern's colour added, all blended over the scene by that alpha
//          (a clear pattern leaves the scene as it was).

struct Params {
  // x saturation, y noise tile, w flags (1 noise, 2 grade)
  film: vec4<f32>,
  // rgb modulation, w how much of the effect shows (1 all)
  modulation: vec4<f32>,
  // x how far the rings bend the picture, y alpha bias, z pixels laid past each edge
  warp: vec4<f32>,
  // xy scene size
  viewport: vec4<f32>,
};

@group(0) @binding(0) var scene: texture_2d<f32>;
@group(0) @binding(1) var noiseMap: texture_2d<f32>;
@group(0) @binding(2) var distortionMap: texture_2d<f32>;
@group(0) @binding(3) var patternMap: texture_2d<f32>;
@group(0) @binding(4) var repeatSampler: sampler;
@group(0) @binding(5) var clampSampler: sampler;
@group(0) @binding(6) var<uniform> params: Params;
@group(0) @binding(7) var smallScene: texture_2d<f32>;

// Side of the small copy (OVERLAY_SCENE_SIZE).
const SMALL_SIZE = 128.0;

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
  let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  return vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
}

fn screen_uv(position: vec4<f32>) -> vec2<f32> {
  return position.xy / params.viewport.xy;
}

@fragment
fn film(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let uv = screen_uv(position);
  let source = textureSampleLevel(scene, clampSampler, uv, 0.0);
  var rgb = source.rgb;
  let flags = u32(params.film.w);
  if ((flags & 1u) != 0u) {
    // One value all the way across, so the noise lies in lines.
    let noiseUv = vec2<f32>(0.0, uv.y * params.film.y);
    rgb += textureSampleLevel(noiseMap, repeatSampler, noiseUv, 0.0).rgb;
  }
  if ((flags & 2u) != 0u) {
    // What each channel takes of red, green and blue: never more than all of it.
    let luma = vec3<f32>(0.3086, 0.6094, 0.082) * (1.0 - params.film.x);
    let one = vec3<f32>(1.0);
    rgb = vec3<f32>(
      dot(min(params.modulation.r * (luma + vec3<f32>(params.film.x, 0.0, 0.0)), one), rgb),
      dot(min(params.modulation.g * (luma + vec3<f32>(0.0, params.film.x, 0.0)), one), rgb),
      dot(min(params.modulation.b * (luma + vec3<f32>(0.0, 0.0, params.film.x)), one), rgb),
    );
  }
  return vec4<f32>(mix(source.rgb, rgb, params.modulation.w), source.a);
}

@fragment
fn shrink(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let uv = position.xy / SMALL_SIZE;
  return textureSampleLevel(scene, clampSampler, uv, 0.0);
}

@fragment
fn overlay(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  // Measured from the bottom left corner, as the pattern and rings are laid.
  let margin = params.warp.z;
  let up = vec2<f32>(position.x, params.viewport.y - position.y);
  let uv = (up + margin) / (params.viewport.xy + 2.0 * margin);
  let rings = textureSampleLevel(distortionMap, clampSampler, uv, 0.0).rg * 2.0 - 1.0;
  let bent = uv + rings * params.warp.x;
  let warped = textureSampleLevel(smallScene, clampSampler, vec2<f32>(bent.x, 1.0 - bent.y), 0.0).rgb;
  let pattern = textureSampleLevel(patternMap, clampSampler, uv, 0.0);
  let keep = step(0.500001, pattern.a + params.warp.y);
  let rgb = min(warped * keep + pattern.rgb, vec3<f32>(1.0));
  let source = textureSampleLevel(scene, clampSampler, screen_uv(position), 0.0).rgb;
  return vec4<f32>(mix(source, rgb, pattern.a * params.modulation.w), 1.0);
}
