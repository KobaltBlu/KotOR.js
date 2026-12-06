// The menu void: a steel-grey radial wash with drifting metal fog from the
// baked noise volume (R far, G mid, B near; depth is time) and two
// counter-rotating god ray layers. Each fog layer scrolls at its own speed,
// far slowest, so they drift past each other.

struct VoidParams {
  // x: fog time 0..1, y: height ÷ width, z: wash intensity, w: overall intensity.
  timing: vec4<f32>,
  // rgb: wash tint.
  color: vec4<f32>,
  // xy: god ray rotation (cos, sin).
  rays: vec4<f32>,
  // xy: far layer scroll, zw: mid layer scroll (tiles, 0..1).
  scrollFarMid: vec4<f32>,
  // xy: near layer scroll.
  scrollNear: vec4<f32>,
};

@group(0) @binding(0) var<uniform> params: VoidParams;
@group(0) @binding(1) var fogVolume: texture_3d<f32>;
@group(0) @binding(2) var godRayMap: texture_2d<f32>;
@group(0) @binding(3) var voidSampler: sampler;
@group(0) @binding(4) var raySampler: sampler;

const METAL = vec3<f32>(0.42, 0.50, 0.60);
const METAL_HI = vec3<f32>(0.58, 0.66, 0.78);
const ETHER_COLOR = vec3<f32>(0.492, 0.572, 0.681);
const RAY_COLOR = vec3<f32>(0.516, 0.596, 0.708);

struct VsOut {
  @builtin(position) position: vec4<f32>,
  // y = 1 at the top.
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VsOut {
  let c = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u)) * 2.0 - 1.0;
  var out: VsOut;
  out.position = vec4<f32>(c, 0.0, 1.0);
  out.uv = c * 0.5 + 0.5;
  return out;
}

fn rotate2D(p: vec2<f32>, cs: vec2<f32>) -> vec2<f32> {
  return vec2<f32>(p.x * cs.x - p.y * cs.y, p.x * cs.y + p.y * cs.x);
}

// Interleaved gradient noise in 0..1: breaks the 8-bit steps in the dark gradients.
fn ditherNoise(pixel: vec2<f32>) -> f32 {
  return fract(52.9829189 * fract(dot(pixel, vec2<f32>(0.06711056, 0.00583715))));
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
  let vUv = in.uv;
  let uv = vUv * 2.0 - 1.0;
  // Both axes relative to width; p.y spans height ÷ width.
  let p = vec2<f32>(vUv.x, vUv.y * params.timing.y);
  let radial = length(uv);

  let base = mix(METAL, params.color.rgb, 0.25) * (1.0 - smoothstep(0.0, 0.5, radial)) * params.timing.z;
  var centerGlow = 1.0 - smoothstep(0.0, 1.1, radial);
  centerGlow *= centerGlow * 0.28;
  let depthVignette = mix(1.05, 0.7, smoothstep(0.15, 1.35, radial));

  // Metal fog: each layer of the tiling volume at its own scroll.
  let t = params.timing.x;
  let far = textureSampleLevel(fogVolume, voidSampler, vec3<f32>(p + params.scrollFarMid.xy, t), 0.0).r;
  let mid = textureSampleLevel(fogVolume, voidSampler, vec3<f32>(p + params.scrollFarMid.zw, t), 0.0).g;
  let near = textureSampleLevel(fogVolume, voidSampler, vec3<f32>(p + params.scrollNear.xy, t), 0.0).b;
  let ridge = pow(1.0 - abs(mid * 2.0 - 1.0), 2.4);
  let dFar = smoothstep(0.28, 0.78, far);
  let dMid = smoothstep(0.32, 0.8, mid) * mix(0.35, 1.0, ridge);
  let dNear = smoothstep(0.45, 0.85, near) * 0.45;
  let density = clamp(dFar * 0.55 + dMid * 0.7 + dNear * 0.35, 0.0, 1.0);
  var fogColor = mix(METAL * 0.35, METAL, density);
  fogColor = mix(fogColor, METAL_HI, ridge * dMid * 0.55);
  let near2 = near * near;
  let near4 = near2 * near2;
  fogColor += METAL_HI * near4 * near4 * 0.12;
  fogColor *= density;

  let value = far - 0.25;
  let smoke = mix(0.46, 0.58, mid);

  // God rays: two layers of the shaft map turning opposite ways, round on
  // any screen shape (x in the same units as y).
  let delta = vec2<f32>(uv.x / params.timing.y, uv.y - 0.28);
  let invDiameter = 0.3571428571;
  let rot = params.rays.xy;
  let shaftsA = textureSampleLevel(godRayMap, raySampler, rotate2D(delta, rot) * invDiameter + 0.5, 0.0).r;
  let shaftsB = textureSampleLevel(godRayMap, raySampler, rotate2D(delta * 0.94, vec2<f32>(rot.x, -rot.y)) * invDiameter + 0.5, 0.0).r;
  let rays = min(shaftsA * 0.72 + shaftsB * 0.32, 1.0) * (0.35 + density * 0.65);

  var rgb = base * 0.7 + ETHER_COLOR * (centerGlow + value * 0.18) * 0.85;
  rgb += fogColor * 0.8;
  rgb += METAL * value * 0.28;
  rgb = mix(rgb, rgb * smoke * 1.15 + METAL * (smoke - 0.5) * 0.16, 0.32);
  rgb += RAY_COLOR * rays * 0.7;
  rgb *= depthVignette;
  rgb = max(rgb * params.timing.w, vec3<f32>(0.0));
  rgb += (ditherNoise(in.position.xy) - 0.5) / 255.0;
  return vec4<f32>(rgb, 1.0);
}
