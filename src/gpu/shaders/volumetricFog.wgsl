// Volumetric fog over a camera-aligned froxel grid (x, y screen tiles, z
// slices spaced exponentially in view distance). cs_inject fills each froxel
// with the light scattered toward the eye (rgb) and the medium's extinction
// (a); cs_integrate marches each column from the eye and stores the light
// gathered and the transmittance left at each slice's far edge.
//
// The medium follows the scene's linear fog: unlit, it fogs a surface by
// exactly the linear fog factor, so turning it on keeps the area's look and
// adds sun shafts through the shadow maps, light glow and drifting density.

#include <common>
#include <shadows>

struct FogLight {
  position: vec4<f32>,
  color: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(0) @binding(3) var<storage, read> fogLights: array<FogLight>;

struct VolumeParams {
  inverseViewProjection: mat4x4<f32>,
  // x width, y height, z slices, w light count.
  grid: vec4<f32>,
  // x phase anisotropy, y light scale, z density noise, w shadowed fog darkness.
  look: vec4<f32>,
};

@group(1) @binding(0) var<uniform> params: VolumeParams;
@group(1) @binding(1) var scatterOut: texture_storage_3d<rgba16float, write>;
@group(1) @binding(2) var scatterIn: texture_3d<f32>;
@group(1) @binding(3) var integratedOut: texture_storage_3d<rgba16float, write>;

// Lights glow in the fog only within their reach: those attenuating to 1/26
// beyond this distance (area-wide fill and sun lights) are left out.
const GLOW_REACH = 60.0;
const GLOW_MIN_QUADRATIC = 25.0 / (GLOW_REACH * GLOW_REACH);

// Distance from the eye to slice edge k (0 .. slices).
fn slice_edge(k: f32) -> f32 {
  return frame.volumetric.y * exp(frame.volumetric.w * k / params.grid.z);
}

// Optical depth of the fog between view distances a and b. Density rises as
// 1 / (far - d) between the fog's near and far, which reproduces the linear
// fog factor; it levels off just before far and stays thick beyond it.
fn optical_depth(a: f32, b: f32) -> f32 {
  let near = frame.fogParams.x;
  let far = max(frame.fogParams.y, near + 1e-3);
  let floorGap = 0.02 * (far - near);
  let a0 = clamp(a, near, far);
  let b0 = clamp(b, near, far);
  var depth = log(max(far - a0, floorGap) / max(far - b0, floorGap));
  depth += max(b - max(a, far), 0.0) * 4.0 / (far - near);
  return max(depth, 0.0);
}

fn hash3(p: vec3<f32>) -> f32 {
  let q = fract(p * vec3<f32>(0.1031, 0.1030, 0.0973));
  let r = q + dot(q, q.yxz + 33.33);
  return fract((r.x + r.y) * r.z);
}

fn value_noise(p: vec3<f32>) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let n000 = hash3(i);
  let n100 = hash3(i + vec3<f32>(1.0, 0.0, 0.0));
  let n010 = hash3(i + vec3<f32>(0.0, 1.0, 0.0));
  let n110 = hash3(i + vec3<f32>(1.0, 1.0, 0.0));
  let n001 = hash3(i + vec3<f32>(0.0, 0.0, 1.0));
  let n101 = hash3(i + vec3<f32>(1.0, 0.0, 1.0));
  let n011 = hash3(i + vec3<f32>(0.0, 1.0, 1.0));
  let n111 = hash3(i + vec3<f32>(1.0, 1.0, 1.0));
  let x00 = mix(n000, n100, u.x);
  let x10 = mix(n010, n110, u.x);
  let x01 = mix(n001, n101, u.x);
  let x11 = mix(n011, n111, u.x);
  return mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z);
}

// Henyey-Greenstein phase, normalised so isotropic scattering is 1.
fn phase(cosTheta: f32, g: f32) -> f32 {
  let g2 = g * g;
  return (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * cosTheta, 1e-4), 1.5);
}

// 1 = lit by the distant (sun-like) shadow lights, lower = in their shadow.
fn sun_visibility(position: vec3<f32>) -> f32 {
  var visibility = 1.0;
  let count = min(u32(shadowData.header.x), 4u);
  for (var i = 0u; i < count; i++) {
    let light = shadowData.lights[i];
    if (light.params.y < 0.5) { continue; }
    let clip = light.viewProjection * vec4<f32>(position, 1.0);
    if (clip.w <= 0.0) { continue; }
    let ndc = clip.xyz / clip.w;
    let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    if (any(uv < vec2<f32>(0.0)) || any(uv > vec2<f32>(1.0)) || ndc.z < 0.0 || ndc.z > 1.0) { continue; }
    let lit = textureSampleCompareLevel(shadowMaps, shadowSampler, uv, i, ndc.z - shadowData.bias.x);
    visibility *= mix(1.0, lit, light.params.x);
  }
  return visibility;
}

@compute @workgroup_size(4, 4, 4)
fn cs_inject(@builtin(global_invocation_id) id: vec3<u32>) {
  let grid = params.grid;
  if (f32(id.x) >= grid.x || f32(id.y) >= grid.y || f32(id.z) >= grid.z) { return; }
  let uv = (vec2<f32>(id.xy) + 0.5) / grid.xy;
  // A point well out from the eye (small reversed depth) keeps the ray direction precise.
  let clip = params.inverseViewProjection * vec4<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, 0.001, 1.0);
  let eye = frame.cameraPosition.xyz;
  let ray = normalize(clip.xyz / clip.w - eye);
  let k = f32(id.z);
  let d0 = select(slice_edge(k), 0.0, id.z == 0u);
  let d1 = slice_edge(k + 1.0);
  let position = eye + ray * (0.5 * (d0 + d1));

  // Drifting density: slow wind through two octaves of noise.
  let wind = vec3<f32>(0.6, 0.35, 0.05) * frame.time.x;
  let n = value_noise(position * 0.08 + wind * 0.08) * 0.65 + value_noise(position * 0.23 - wind * 0.15) * 0.35;
  let density = max(1.0 + params.look.z * (n * 2.0 - 1.0), 0.0);
  let extinction = optical_depth(d0, d1) * density / max(d1 - d0, 1e-4);

  // Scattered light: the fog colour, darker inside the sun's shadow, plus
  // sun forward-scatter and the glow around the frame's point lights.
  let fogColor = frame.fogColor.rgb;
  var radiance = fogColor;
  let scale = params.look.y;
  if (frame.sunDirection.w > 0.5) {
    let visibility = sun_visibility(position);
    radiance = fogColor * mix(1.0 - params.look.w, 1.0, visibility);
    let forward = phase(dot(ray, normalize(frame.sunDirection.xyz)), params.look.x);
    radiance += frame.sunColor.rgb * fogColor * visibility * forward * scale * 0.12;
  }
  let lightCount = u32(grid.w);
  for (var i = 0u; i < lightCount; i++) {
    let light = fogLights[i];
    if (light.color.w > 0.5 || light.position.w < GLOW_MIN_QUADRATIC) { continue; }
    let toLight = light.position.xyz - position;
    let d2 = dot(toLight, toLight);
    let atten = 1.0 / (1.0 + light.position.w * d2);
    radiance += light.color.rgb * atten * atten * scale * 0.5;
  }
  textureStore(scatterOut, id, vec4<f32>(radiance, extinction));
}

@compute @workgroup_size(8, 8, 1)
fn cs_integrate(@builtin(global_invocation_id) id: vec3<u32>) {
  let grid = params.grid;
  if (f32(id.x) >= grid.x || f32(id.y) >= grid.y) { return; }
  let slices = u32(grid.z);
  var gathered = vec3<f32>(0.0);
  var transmittance = 1.0;
  for (var z = 0u; z < slices; z++) {
    let k = f32(z);
    let d0 = select(slice_edge(k), 0.0, z == 0u);
    let d1 = slice_edge(k + 1.0);
    let froxel = textureLoad(scatterIn, vec3<u32>(id.xy, z), 0);
    let stepT = exp(-froxel.a * (d1 - d0));
    gathered += transmittance * froxel.rgb * (1.0 - stepT);
    transmittance *= stepT;
    textureStore(integratedOut, vec3<u32>(id.xy, z), vec4<f32>(gathered, transmittance));
  }
}
