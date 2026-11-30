// Frame shadow maps, bind group 0 bindings 4-6 (ShadowMaps): one depth layer
// per shadow-casting light, sampled with a comparison sampler.

struct ShadowLight {
  // World -> shadow clip space ([0, 1] depth).
  viewProjection: mat4x4<f32>,
  // xyz light position, w influence radius (radial fade, XY plane).
  position: vec4<f32>,
  // x strength, y distant (0 local .. 1 sun-like).
  params: vec4<f32>,
};

struct ShadowData {
  // x count, y texel size, z radial fade start (fraction of influence), w edge fade width.
  header: vec4<f32>,
  // x constant bias, y slope bias, z floor bias scale, w floor normal z.
  bias: vec4<f32>,
  // x soft local tap spacing (texels), y soft distant tap spacing, z darkness floor, w soft (0 / 1).
  sampling: vec4<f32>,
  // x soft local depth compare half-width, y soft distant.
  softness: vec4<f32>,
  lights: array<ShadowLight, 4>,
};

@group(0) @binding(4) var<uniform> shadowData: ShadowData;
@group(0) @binding(5) var shadowMaps: texture_depth_2d_array;
@group(0) @binding(6) var shadowSampler: sampler_comparison;

// 1 = fully lit, lower = in shadow. `flatLightmapped` loosens the bias on
// lightmapped floors (receivers that face up), where acne shows most.
//
// Written without `continue` and with a fixed light loop bound: an Intel Iris
// Xe (D3D12) hung the GPU on first drawing shadow receivers, and data-bound
// loops with early continues around texture taps are a likely trigger.
fn shadow_factor(position: vec3<f32>, normal: vec3<f32>, flatLightmapped: bool) -> f32 {
  var factor = 1.0;
  let count = min(u32(shadowData.header.x), 4u);
  let texel = shadowData.header.y;
  for (var i = 0u; i < 4u; i++) {
    if (i >= count) { break; }
    factor *= shadow_light_factor(i, position, normal, flatLightmapped, texel);
  }
  return factor;
}

// One shadow light's darkening (1 = none) at a receiver.
fn shadow_light_factor(i: u32, position: vec3<f32>, normal: vec3<f32>, flatLightmapped: bool, texel: f32) -> f32 {
  let light = shadowData.lights[i];
  let clip = light.viewProjection * vec4<f32>(position, 1.0);
  if (clip.w <= 0.0) { return 1.0; }
  let ndc = clip.xyz / clip.w;
  let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
  if (any(uv < vec2<f32>(0.0)) || any(uv > vec2<f32>(1.0)) || ndc.z < 0.0 || ndc.z > 1.0) { return 1.0; }

  let influence = light.position.w;
  let radial = 1.0 - smoothstep(influence * shadowData.header.z, influence, distance(light.position.xy, position.xy));
  let edge = smoothstep(0.0, shadowData.header.w, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
  let fade = radial * edge;
  if (fade <= 0.0) { return 1.0; }

  let toLight = normalize(light.position.xyz - position);
  let cosTheta = clamp(dot(normal, toLight), 0.0, 1.0);
  let tanTheta = sqrt(max(1.0 - cosTheta * cosTheta, 0.0)) / max(cosTheta, 0.05);
  let bias = shadowData.bias;
  let scale = select(1.0, bias.z, flatLightmapped && normal.z > bias.w);
  let compare = ndc.z - (bias.x + bias.y * min(tanTheta, 20.0)) * scale;

  // Soft: a 5x5 PCF over every tap at the soft spacing, each compare
  // widened by the depth half-width. Hard: local lamps a 3x3 one texel
  // apart, distant lights the centre tap (blended by how distant).
  let distant = light.params.y;
  let soft = shadowData.sampling.w;
  let spread = mix(1.0, mix(shadowData.sampling.x, shadowData.sampling.y, distant), soft);
  let width = mix(shadowData.softness.x, shadowData.softness.y, distant);
  var lit = 0.0;
  var weights = 0.0;
  for (var y = -2; y <= 2; y++) {
    for (var x = -2; x <= 2; x++) {
      let centre = select(0.0, 1.0, x == 0 && y == 0);
      let local3 = select(0.0, 1.0, abs(x) <= 1 && abs(y) <= 1);
      let weight = mix(mix(local3, centre, distant), 1.0, soft);
      if (weight > 0.0) {
        let tap = uv + vec2<f32>(f32(x), f32(y)) * texel * spread;
        var tapLit: f32;
        if (soft > 0.5) {
          // The far half of the window stops at the cleared depth: near the
          // far plane (where perspective depth crowds toward 1) it would
          // otherwise pass 1.0 and shade receivers with nothing in front.
          tapLit = 0.5 * (textureSampleCompareLevel(shadowMaps, shadowSampler, tap, i, compare - width)
            + textureSampleCompareLevel(shadowMaps, shadowSampler, tap, i, min(compare + width, 1.0)));
        } else {
          tapLit = textureSampleCompareLevel(shadowMaps, shadowSampler, tap, i, compare);
        }
        lit += tapLit * weight;
        weights += weight;
      }
    }
  }
  lit = lit / max(weights, 1.0);
  let darkened = 1.0 - light.params.x * (1.0 - shadowData.sampling.z);
  return mix(1.0, mix(darkened, 1.0, lit), fade);
}
