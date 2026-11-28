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
  // x local tap spacing (texels), y distant tap spacing, z darkness floor.
  sampling: vec4<f32>,
  lights: array<ShadowLight, 4>,
};

@group(0) @binding(4) var<uniform> shadowData: ShadowData;
@group(0) @binding(5) var shadowMaps: texture_depth_2d_array;
@group(0) @binding(6) var shadowSampler: sampler_comparison;

// 1 = fully lit, lower = in shadow. `flatLightmapped` loosens the bias on
// lightmapped floors (receivers that face up), where acne shows most.
fn shadow_factor(position: vec3<f32>, normal: vec3<f32>, flatLightmapped: bool) -> f32 {
  var factor = 1.0;
  let count = min(u32(shadowData.header.x), 4u);
  let texel = shadowData.header.y;
  for (var i = 0u; i < count; i++) {
    let light = shadowData.lights[i];
    let clip = light.viewProjection * vec4<f32>(position, 1.0);
    if (clip.w <= 0.0) { continue; }
    let ndc = clip.xyz / clip.w;
    let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    if (any(uv < vec2<f32>(0.0)) || any(uv > vec2<f32>(1.0)) || ndc.z < 0.0 || ndc.z > 1.0) { continue; }

    let influence = light.position.w;
    let radial = 1.0 - smoothstep(influence * shadowData.header.z, influence, distance(light.position.xy, position.xy));
    let edge = smoothstep(0.0, shadowData.header.w, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
    let fade = radial * edge;
    if (fade <= 0.0) { continue; }

    let toLight = normalize(light.position.xyz - position);
    let cosTheta = clamp(dot(normal, toLight), 0.0, 1.0);
    let tanTheta = sqrt(max(1.0 - cosTheta * cosTheta, 0.0)) / max(cosTheta, 0.05);
    let bias = shadowData.bias;
    let scale = select(1.0, bias.z, flatLightmapped && normal.z > bias.w);
    let compare = ndc.z - (bias.x + bias.y * min(tanTheta, 20.0)) * scale;

    let spread = select(shadowData.sampling.x, shadowData.sampling.y, light.params.y > 0.99);
    var lit = 0.0;
    if (spread <= 0.0) {
      lit = textureSampleCompareLevel(shadowMaps, shadowSampler, uv, i, compare);
    } else {
      for (var y = -1; y <= 1; y++) {
        for (var x = -1; x <= 1; x++) {
          lit += textureSampleCompareLevel(shadowMaps, shadowSampler, uv + vec2<f32>(f32(x), f32(y)) * texel * spread, i, compare);
        }
      }
      lit = lit / 9.0;
    }
    let darkened = 1.0 - light.params.x * (1.0 - shadowData.sampling.z);
    factor *= mix(1.0, mix(darkened, 1.0, lit), fade);
  }
  return factor;
}
