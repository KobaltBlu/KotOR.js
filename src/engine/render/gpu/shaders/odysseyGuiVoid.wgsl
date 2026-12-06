// The menu void: a steel-grey radial wash with drifting metal fog from the
// baked noise volume (R far, G mid, B near; depth is time) and two
// counter-rotating god ray layers. Each fog layer scrolls at its own speed,
// far slowest, so they drift past each other. The nearer layers are
// stretched sideways into wisps, a slow pool of light off-centre lights the
// mist and the corners fall away to dark. Dust drifts up through the mist,
// lit by it: it takes the mist's own colour and shows only where the mist is
// lit, soft points far off and faint out-of-focus discs close by.
// The whole wash can be graded toward one tint (TSL's warmer void).
//
// Space adds three layers of stars behind the fog (thinner fog shows more of
// them), a faint distant nebula (teal gas, warm dust lanes that hide the
// stars behind them) and glints on the brightest stars. Starlight
// takes on the mist's colour and screens over it, so it sits in the mist.

struct VoidParams {
  // x: fog time 0..1, y: height ÷ width, z: wash intensity, w: overall intensity.
  timing: vec4<f32>,
  // rgb: wash tint, w: how far the whole wash is graded toward that tint.
  color: vec4<f32>,
  // xy: god ray rotation (cos, sin).
  rays: vec4<f32>,
  // xy: far layer scroll, zw: mid layer scroll (tiles, 0..1).
  scrollFarMid: vec4<f32>,
  // xy: near layer scroll.
  scrollNear: vec4<f32>,
  // x: 1 for space, y: unused, z: seconds, w: pixels per 1080-line pixel.
  space: vec4<f32>,
  // Star layer drift in cells: xy far, zw mid.
  starsFarMid: vec4<f32>,
  // xy: near star layer drift.
  starsNear: vec4<f32>,
  // Mote layer drift in cells: xy far, zw mid.
  motesFarMid: vec4<f32>,
  // xy: near (out of focus) mote layer drift.
  motesNear: vec4<f32>,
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

// Star cells per layer (far, mid, near) at 1080 lines, and how often the
// cells repeat (wide enough that no screen shows a repeat).
const STAR_CELL_PIXELS = vec3<f32>(22.0, 40.0, 75.0);
const STAR_PERIOD = 4096.0;
// Share of cells holding a star, per layer.
const STAR_DENSITY = vec3<f32>(0.55, 0.42, 0.3);
const STAR_BLUE = vec3<f32>(0.70, 0.80, 1.0);
const STAR_WHITE = vec3<f32>(1.0, 0.98, 0.95);
const STAR_WARM = vec3<f32>(1.0, 0.84, 0.66);
// Starlight's strength, and how far it takes on the colour of the mist it
// shines through (0 keeps the star's own colour).
const STAR_GAIN = 0.6;
const STAR_MIST_TINT = 0.55;
// Motes per layer (far, mid, near): cell size at 1080 lines, share of cells
// holding one, and radius in pixels (near ones are wide, soft discs).
const MOTE_CELL_PIXELS = vec3<f32>(28.0, 64.0, 170.0);
const MOTE_DENSITY = vec3<f32>(0.2, 0.14, 0.07);
const MOTE_RADIUS = vec3<f32>(1.3, 2.2, 10.0);
// How much brighter than the mist around it a mote glows at its peak.
const MOTE_GLOW = 2.2;
// Pools of light in the margins either side of the menu art (the main one
// right, a weaker one left): radius (fraction of the width) and how much they
// lift the mist.
const POOL_RADIUS = 0.3;
const POOL_LIFT = 5.5;
const LUMA = vec3<f32>(0.2126, 0.7152, 0.0722);
// Distant nebula: teal gas, warm dust lanes across it and a gold rim where
// the dust meets the gas. Kept faint: it should only be noticed on a look.
const NEBULA_TEAL = vec3<f32>(0.20, 0.48, 0.54);
const NEBULA_DEEP = vec3<f32>(0.14, 0.24, 0.42);
const NEBULA_GOLD = vec3<f32>(0.95, 0.6, 0.28);
const NEBULA_DUST = vec3<f32>(0.30, 0.19, 0.13);
const NEBULA_GAIN = 0.4;

fn starHash(cell: vec2<f32>, layer: u32) -> vec4<f32> {
  let wrapped = cell - floor(cell / STAR_PERIOD) * STAR_PERIOD;
  var v = vec3<u32>(vec2<u32>(wrapped), layer) * 1664525u + vec3<u32>(1013904223u);
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  v ^= v >> vec3<u32>(16u);
  v.x += v.y * v.z;
  v.y += v.z * v.x;
  v.z += v.x * v.y;
  let w = v.x ^ (v.y >> 3u) ^ (v.z << 5u);
  return vec4<f32>(vec4<u32>(v, w) >> vec4<u32>(8u)) / 16777216.0;
}

// One star layer's light at screen pixel `px`: at most one star per cell,
// most of them faint, a few bright ones with four-point glints.
fn starLayer(px: vec2<f32>, layer: u32, offset: vec2<f32>, glints: f32) -> vec3<f32> {
  let scale = params.space.w;
  let cellPixels = STAR_CELL_PIXELS[layer] * scale;
  let q = px / cellPixels + offset;
  let cell = floor(q);
  let h = starHash(cell, layer);
  if (h.x > STAR_DENSITY[layer]) { return vec3<f32>(0.0); }
  // Kept off the cell's edges, so a star and its glint stay inside it.
  let centre = cell + 0.22 + 0.56 * h.yz;
  let d = (q - centre) * cellPixels;
  let bright = pow(h.w, 5.0);
  let radius = mix(0.6, 1.5, bright) * scale;
  var light = exp(-dot(d, d) / (radius * radius)) * mix(0.3, 1.5, bright);
  if (glints > 0.0 && bright > 0.55) {
    let reach = mix(5.0, 11.0, bright) * scale;
    let thin = 0.55 * scale;
    let spikes = exp(-abs(d.y) / thin - abs(d.x) / reach) + exp(-abs(d.x) / thin - abs(d.y) / reach);
    light += spikes * 0.45 * bright;
  }
  let twinkle = 0.72 + 0.28 * sin(params.space.z * (1.1 + 2.6 * fract(h.y * 7.31)) + h.z * 40.0);
  let temperature = fract(h.x * 13.7 + h.w * 3.1);
  let color = select(select(STAR_WARM, STAR_WHITE, temperature < 0.82), STAR_BLUE, temperature < 0.5);
  return color * light * twinkle;
}

// One mote layer at screen pixel `px`: at most one mote per cell, swaying as
// it rises and slowly fading in and out. The near layer is out of focus: a
// faint disc with a soft rim instead of a point.
fn moteLayer(px: vec2<f32>, layer: u32, offset: vec2<f32>) -> f32 {
  let scale = params.space.w;
  let cellPixels = MOTE_CELL_PIXELS[layer] * scale;
  let q = px / cellPixels + offset;
  let cell = floor(q);
  let h = starHash(cell, layer + 13u);
  if (h.x > MOTE_DENSITY[layer]) { return 0.0; }
  let seconds = params.space.z;
  let sway = vec2<f32>(sin(seconds * (0.35 + 0.4 * h.w) + h.y * 6.2832), 0.0) * 0.1;
  let centre = cell + 0.28 + 0.44 * h.yz + sway;
  let d = (q - centre) * cellPixels;
  let dist = length(d);
  let fade = 0.5 + 0.5 * sin(seconds * (0.25 + 0.35 * h.z) + h.w * 40.0);
  let radius = MOTE_RADIUS[layer] * mix(0.7, 1.4, h.w) * scale;
  if (layer == 2u) {
    let disc = 1.0 - smoothstep(radius * 0.55, radius, dist);
    return disc * (0.16 + 0.1 * smoothstep(radius * 0.4, radius * 0.95, dist)) * fade;
  }
  return exp(-dist * dist / (radius * radius)) * mix(0.35, 0.9, h.w) * fade;
}

// Every star layer at `px`, each dimmed where the fog in front of it is thick.
fn starField(px: vec2<f32>, density: f32) -> vec3<f32> {
  return starLayer(px, 0u, params.starsFarMid.xy, 0.0) * (1.0 - 0.9 * density)
    + starLayer(px, 1u, params.starsFarMid.zw, 0.0) * (1.0 - 0.75 * density)
    + starLayer(px, 2u, params.starsNear.xy, 1.0) * (1.0 - 0.55 * density);
}

// Interleaved gradient noise in 0..1: breaks the 8-bit steps in the dark gradients.
// The distant nebula at `p`: rgb is its light, w how much its dust hides
// what lies behind it. Large, slow shapes from the fog volume, far below the
// mist's scale so they read as far away.
fn nebulaField(p: vec2<f32>, t: f32) -> vec4<f32> {
  let drift = params.scrollFarMid.xy * 0.25;
  let gasN = textureSampleLevel(fogVolume, voidSampler, vec3<f32>(p * 0.3 + drift, fract(t + 0.31)), 0.0).g;
  let hueN = textureSampleLevel(fogVolume, voidSampler, vec3<f32>(p * 0.22 - drift + 0.43, fract(t + 0.77)), 0.0).r;
  let dustN = textureSampleLevel(fogVolume, voidSampler,
    vec3<f32>(p * vec2<f32>(0.5, 0.62) + drift * 1.4 + 0.17, fract(t + 0.58)), 0.0).g;
  let gas = smoothstep(0.36, 0.8, gasN);
  // Dust: the denser lanes, and a rim just outside them where the gas is lit.
  let dust = smoothstep(0.54, 0.68, dustN) * gas;
  let rim = smoothstep(0.42, 0.53, dustN) * (1.0 - smoothstep(0.54, 0.62, dustN)) * gas;
  var light = mix(NEBULA_DEEP, NEBULA_TEAL, smoothstep(0.3, 0.6, hueN)) * gas * (1.0 - 0.8 * dust);
  light += NEBULA_GOLD * rim * 0.9 + NEBULA_DUST * dust * 0.6;
  return vec4<f32>(light, dust);
}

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
  // The nearer layers stretched sideways, so they read as wisps.
  let wisp = p * vec2<f32>(0.62, 1.35);
  let far = textureSampleLevel(fogVolume, voidSampler, vec3<f32>(p + params.scrollFarMid.xy, t), 0.0).r;
  let mid = textureSampleLevel(fogVolume, voidSampler, vec3<f32>(wisp + params.scrollFarMid.zw, t), 0.0).g;
  let near = textureSampleLevel(fogVolume, voidSampler, vec3<f32>(wisp + params.scrollNear.xy, t), 0.0).b;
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

  // Slow pools of light that light the mist around them, where the art leaves the void showing.
  let seconds = params.space.z;
  let hw = params.timing.y;
  let rightCentre = vec2<f32>(0.84 + 0.04 * sin(seconds * 0.031), (0.52 + 0.08 * cos(seconds * 0.027)) * hw);
  let leftCentre = vec2<f32>(0.15 + 0.04 * cos(seconds * 0.023), (0.38 + 0.08 * sin(seconds * 0.019)) * hw);
  let fromRight = (p - rightCentre) * vec2<f32>(1.0, 0.6);
  let fromLeft = (p - leftCentre) * vec2<f32>(1.0, 0.6);
  let pool = max(exp(-dot(fromRight, fromRight) / (POOL_RADIUS * POOL_RADIUS)),
    0.65 * exp(-dot(fromLeft, fromLeft) / (POOL_RADIUS * POOL_RADIUS)));
  fogColor *= 0.55 + POOL_LIFT * pool;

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
  // God rays kept soft; the pool of light carries the scene.
  rgb += RAY_COLOR * rays * 0.35;
  rgb += ETHER_COLOR * pool * 0.4;
  rgb *= depthVignette;
  // The corners fall away to dark.
  let corner = smoothstep(0.7, 1.45, length(uv * vec2<f32>(1.0, 0.85)));
  rgb *= 1.0 - 0.6 * corner;

  // Dust lit by the mist: it brightens the mist where it floats, so it
  // carries the mist's colour and disappears where the mist is dark.
  let motes = moteLayer(in.position.xy, 0u, params.motesFarMid.xy)
    + moteLayer(in.position.xy, 1u, params.motesFarMid.zw)
    + moteLayer(in.position.xy, 2u, params.motesNear.xy);
  rgb *= 1.0 + MOTE_GLOW * motes * smoothstep(0.05, 0.5, pool);

  // Grade toward the tint: one colour family, keeping the light and shade.
  let tintLuma = max(dot(params.color.rgb, LUMA), 1e-4);
  rgb = mix(rgb, dot(rgb, LUMA) * params.color.rgb / tintLuma, params.color.w);

  var stars = vec3<f32>(0.0);
  if (params.space.x > 0.5) {
    // The steel fog, a little dimmer so the stars read, with a faint nebula tint.
    // Behind the fog: thicker mist veils more of it.
    let nebula = nebulaField(p, t);
    rgb = rgb * 0.85 + nebula.rgb * NEBULA_GAIN * (1.0 - 0.6 * density);
    // Stars behind the dust lanes are hidden by them.
    stars = starField(in.position.xy, density) * STAR_GAIN * (1.0 - 0.75 * nebula.w);
  }
  rgb = max(rgb * params.timing.w, vec3<f32>(0.0));

  // Starlight seen through the mist: it takes on the graded mist's colour
  // and screens over it, so it softens where the mist is already bright.
  let mistHue = clamp(rgb / max(dot(rgb, LUMA), 1e-3), vec3<f32>(0.0), vec3<f32>(2.0));
  stars = mix(stars, dot(stars, LUMA) * mistHue, STAR_MIST_TINT);
  rgb += stars * clamp(vec3<f32>(1.0) - rgb, vec3<f32>(0.0), vec3<f32>(1.0));
  rgb += (ditherNoise(in.position.xy) - 0.5) / 255.0;
  return vec4<f32>(rgb, 1.0);
}
