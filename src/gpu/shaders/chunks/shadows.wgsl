// The frame's shadow map, bind group 0 bindings 4-6 (ShadowMaps): what the
// one shadow-casting light sees of the casters, sampled with a comparison
// sampler.

struct ShadowLight {
  // World -> shadow clip space ([0, 1] depth).
  viewProjection: mat4x4<f32>,
  // xyz light position, w influence radius.
  position: vec4<f32>,
  // x darkness (the light's fade), y distant (0 local .. 1 sun-like).
  params: vec4<f32>,
  // The level disc the darkness is laid out on: xy centre, z height, w radius.
  disc: vec4<f32>,
};

struct ShadowData {
  // x count, y soft (0 / 1), z receiver bias (metres towards the light),
  // w soft tap spacing (fraction of the screen).
  header: vec4<f32>,
  lights: array<ShadowLight, 1>,
};

@group(0) @binding(4) var<uniform> shadowData: ShadowData;
@group(0) @binding(5) var shadowMaps: texture_depth_2d_array;
@group(0) @binding(6) var shadowSampler: sampler_comparison;

// Weights of the soft filter's 5x5 taps. They are drawn four at a time, and
// each group's own sum fades what it adds, so a soft shadow falls off with
// the square of its strength.
const SHADOW_TAPS = array<f32, 28>(
  0.12, 0.25, 0.29, 0.25,
  0.12, 0.25, 0.49, 0.58,
  0.49, 0.25, 0.29, 0.58,
  0.67, 0.58, 0.29, 0.25,
  0.49, 0.58, 0.49, 0.25,
  0.12, 0.25, 0.29, 0.25,
  0.12, 0.0, 0.0, 0.0);
const SHADOW_TAP_SCALE = 0.4;

// How dark a full shadow would be where the eye's ray to a receiver meets the
// disc: half at its centre, nothing at its rim or above its horizon.
fn shadow_disc(position: vec3<f32>, eye: vec3<f32>) -> f32 {
  let light = shadowData.lights[0];
  let drop = position.z - eye.z;
  let along = (light.disc.z - eye.z) / select(drop, 1e-6, abs(drop) < 1e-6);
  if (shadowData.header.x < 0.5 || along <= 0.0) { return 0.0; }
  let hit = eye.xy + (position.xy - eye.xy) * along;
  return 0.5 * light.params.x * max(1.0 - distance(hit, light.disc.xy) / max(light.disc.w, 1e-3), 0.0);
}

// The receiver in the light's clip space, nudged towards the light.
fn shadow_clip(position: vec3<f32>) -> vec4<f32> {
  let light = shadowData.lights[0];
  let nudged = position + normalize(light.position.xyz - position) * shadowData.header.z;
  return light.viewProjection * vec4<f32>(nudged, 1.0);
}

// 1 = hidden from the light, 0 = lit or outside the map.
fn shadow_covered(clip: vec4<f32>) -> f32 {
  let ndc = clip.xyz / max(clip.w, 1e-6);
  let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
  if (clip.w <= 0.0 || any(uv < vec2<f32>(0.0)) || any(uv > vec2<f32>(1.0)) || ndc.z < 0.0 || ndc.z > 1.0) { return 0.0; }
  return 1.0 - textureSampleCompareLevel(shadowMaps, shadowSampler, uv, 0, ndc.z);
}

// One tap for surfaces too broken up to filter across (grass): 1 = no shadow.
fn shadow_factor_single(position: vec3<f32>, eye: vec3<f32>) -> f32 {
  let dark = shadow_disc(position, eye);
  if (dark <= 0.0) { return 1.0; }
  let full = mix(dark, 2.05 * dark * dark, shadowData.header.y);
  return 1.0 - full * shadow_covered(shadow_clip(position));
}

// What a receiver keeps of its colour (1 = no shadow). `right` and `down` are
// the receiver's steps to the next pixel (dpdx / dpdy of its position), taken
// by the caller in uniform control flow: soft taps are spaced on the screen,
// so shadows blur by the same few pixels near and far.
//
// Written without `continue` and with fixed loop bounds: an Intel Iris Xe
// (D3D12) hung the GPU on first drawing shadow receivers, and data-bound
// loops with early continues around texture taps are a likely trigger.
fn shadow_factor(position: vec3<f32>, eye: vec3<f32>, right: vec3<f32>, down: vec3<f32>, screen: vec2<f32>) -> f32 {
  let dark = shadow_disc(position, eye);
  if (dark <= 0.0) { return 1.0; }
  let clip = shadow_clip(position);
  if (shadowData.header.y < 0.5) { return 1.0 - dark * shadow_covered(clip); }
  let matrix = shadowData.lights[0].viewProjection;
  let across = matrix * vec4<f32>(shadow_step(right * screen.x), 0.0);
  let under = matrix * vec4<f32>(shadow_step(down * screen.y), 0.0);
  var taps = SHADOW_TAPS;
  var total = 0.0;
  for (var row = 0; row < 7; row++) {
    var sum = 0.0;
    for (var k = 0; k < 4; k++) {
      let tap = row * 4 + k;
      if (tap < 25) {
        let offset = vec2<f32>(f32(tap % 5 - 2), f32(tap / 5 - 2));
        sum += taps[tap] * shadow_covered(clip + across * offset.x + under * offset.y);
      }
    }
    sum *= SHADOW_TAP_SCALE * dark;
    total += sum * sum;
  }
  return 1.0 - min(total, 1.0);
}

// A tap's step over the receiver, held short where the surface breaks off.
fn shadow_step(pixels: vec3<f32>) -> vec3<f32> {
  let step = pixels * shadowData.header.w;
  let size = length(step);
  return step * min(1.0, 2.0 / max(size, 1e-6));
}
