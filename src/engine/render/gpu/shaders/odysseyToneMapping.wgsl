// Tone mapping and auto exposure (Enhanced Graphics). The scene is authored
// for the display (gamma space, mostly within [0, 1]); it is taken to linear,
// scaled by the exposure, tone mapped and taken back, so what is not over-
// bright keeps its original look.
//
// cs_exposure measures the scene's average log luminance on a 64 x 64 grid,
// leaving out black (letterbox bars, the void beyond the level), and eases
// the stored exposure toward (key / average) ^ strength, within [min, max]:
// partly adapting, so dark places stay darker than bright ones.
// fs_tonemap applies the exposure and the curve: 1 neutral (only highlights
// above 0.76 roll off), 2 filmic (ACES fit, pre-scaled so mid grey stays
// put, shadows below it left as authored); 0 exposure only.

struct Params {
  // x mode (0 none, 1 neutral, 2 filmic), y auto exposure on, z frame seconds, w key.
  settings: vec4<f32>,
  // x min exposure, y max exposure, z brightening speed, w darkening speed.
  exposure: vec4<f32>,
  // x adaptation strength (0 none, 1 full).
  adaptation: vec4<f32>,
};

struct ExposureState {
  // <= 0 until first measured.
  exposure: f32,
  // The last measured average linear luminance.
  average: f32,
};

@group(0) @binding(0) var sceneTexture: texture_2d<f32>;
@group(0) @binding(1) var<storage, read_write> state: ExposureState;
@group(0) @binding(2) var<uniform> params: Params;

const GRID: u32 = 64u;
const GAMMA: f32 = 2.2;
const FILMIC_PRESCALE: f32 = 0.72;
// Linear values below FILMIC_TOE_END keep their authored value; from there to
// mid grey (FILMIC_PIVOT, where the ACES fit gives back what it is given)
// they ease onto the curve.
const FILMIC_TOE_END: f32 = 0.02;
const FILMIC_PIVOT: f32 = 0.18;

// Luminance below this is black, not dark: it does not count.
const BLACK: f32 = 0.002;
// Dark pixels count as at least this bright, so a few do not swing the average.
const FLOOR: f32 = 0.01;

var<workgroup> partial: array<f32, 256>;
var<workgroup> counted: array<f32, 256>;

fn luminance(c: vec3<f32>) -> f32 {
  return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

fn to_linear(c: vec3<f32>) -> vec3<f32> {
  return pow(max(c, vec3<f32>(0.0)), vec3<f32>(GAMMA));
}

fn to_display(c: vec3<f32>) -> vec3<f32> {
  return pow(max(c, vec3<f32>(0.0)), vec3<f32>(1.0 / GAMMA));
}

@compute @workgroup_size(256)
fn cs_exposure(@builtin(local_invocation_index) index: u32) {
  let size = vec2<f32>(textureDimensions(sceneTexture));
  var sum = 0.0;
  var count = 0.0;
  for (var k = 0u; k < 16u; k++) {
    let cell = index * 16u + k;
    let grid = vec2<f32>(f32(cell % GRID) + 0.5, f32(cell / GRID) + 0.5) / f32(GRID);
    let c = textureLoad(sceneTexture, vec2<i32>(grid * size), 0).rgb;
    let l = luminance(to_linear(c));
    if (l > BLACK) {
      sum += log(max(l, FLOOR));
      count += 1.0;
    }
  }
  partial[index] = sum;
  counted[index] = count;
  workgroupBarrier();
  for (var stride = 128u; stride > 0u; stride = stride >> 1u) {
    if (index < stride) {
      partial[index] = partial[index] + partial[index + stride];
      counted[index] = counted[index] + counted[index + stride];
    }
    workgroupBarrier();
  }
  if (index == 0u) {
    // An all-black frame (fade, loading) leaves the exposure where it is.
    if (counted[0] < 1.0) { return; }
    let average = exp(partial[0] / counted[0]);
    state.average = average;
    let goal = clamp(pow(params.settings.w / max(average, 1e-4), params.adaptation.x), params.exposure.x, params.exposure.y);
    let current = state.exposure;
    if (current <= 0.0) {
      state.exposure = goal;
    } else {
      let speed = select(params.exposure.w, params.exposure.z, goal > current);
      state.exposure = current + (goal - current) * (1.0 - exp(-params.settings.z * speed));
    }
  }
}

@vertex
fn vs_main(@builtin(vertex_index) vertex: u32) -> @builtin(position) vec4<f32> {
  let uv = vec2<f32>(f32((vertex << 1u) & 2u), f32(vertex & 2u));
  return vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
}

// Highlights above 0.76 roll off toward 1 and lose saturation as they do
// (the shoulder of the Khronos PBR Neutral curve, without its toe).
fn neutral(color: vec3<f32>) -> vec3<f32> {
  let start = 0.76;
  let peak = max(color.r, max(color.g, color.b));
  if (peak < start) {
    return color;
  }
  let d = 1.0 - start;
  let newPeak = 1.0 - d * d / (peak + d - start);
  let scaled = color * (newPeak / peak);
  let g = 1.0 - 1.0 / (0.15 * (peak - newPeak) + 1.0);
  return mix(scaled, vec3<f32>(newPeak), g);
}

// ACES filmic fit (Narkowicz).
fn aces(color: vec3<f32>) -> vec3<f32> {
  let x = color * FILMIC_PRESCALE;
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3<f32>(0.0), vec3<f32>(1.0));
}

// The ACES curve above mid grey (its contrast and highlight shoulder), the
// scene as authored below it. ACES's own toe takes shadows to about a sixth
// of their linear value, and the game's dark areas (Kashyyyk's Shadowlands,
// the Ebon Hawk at night) are lit almost entirely in that range: they would
// go black. The blend runs from FILMIC_TOE_END up to mid grey, where the
// curve passes through unchanged, and keeps it monotone.
fn filmic(color: vec3<f32>) -> vec3<f32> {
  let curve = aces(color);
  let t = smoothstep(vec3<f32>(FILMIC_TOE_END), vec3<f32>(FILMIC_PIVOT), color);
  return mix(color, curve, t);
}

@fragment
fn fs_tonemap(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let c = textureLoad(sceneTexture, vec2<i32>(position.xy), 0);
  var exposure = 1.0;
  if (params.settings.y > 0.5 && state.exposure > 0.0) {
    exposure = state.exposure;
  }
  var rgb = to_linear(c.rgb) * exposure;
  let mode = i32(params.settings.x + 0.5);
  if (mode == 1) {
    rgb = neutral(rgb);
  } else if (mode == 2) {
    rgb = filmic(rgb);
  }
  return vec4<f32>(to_display(rgb), c.a);
}
