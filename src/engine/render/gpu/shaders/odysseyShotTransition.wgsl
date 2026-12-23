// A machinima transition from one shot (`before`) to the next (`after`), or
// through a colour between them, over the finished scene and under the
// picture filter, the bars, the fades and the HUD.

struct Params {
  // x how far along (0..1), y the edge's softness as a part of the way it
  // goes, z blur sigma in pixels, w 1 to go the other way
  progress: vec4<f32>,
  // xy the way the new shot travels, as parts of the picture (one of them 0),
  // z 1 to dip out of the old shot
  travel: vec4<f32>,
  // rgb the colour of a dip, w how much of it
  dip: vec4<f32>,
};

@group(0) @binding(0) var before: texture_2d<f32>;
@group(0) @binding(1) var after: texture_2d<f32>;
@group(0) @binding(2) var<uniform> params: Params;
@group(0) @binding(3) var smoothSampler: sampler;

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
  let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  return vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn dissolve(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let at = vec2<i32>(position.xy);
  return vec4<f32>(mix(textureLoad(before, at, 0).rgb, textureLoad(after, at, 0).rgb, params.progress.x), 1.0);
}

@fragment
fn dip(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let at = vec2<i32>(position.xy);
  let shot = select(textureLoad(after, at, 0).rgb, textureLoad(before, at, 0).rgb, params.travel.z > 0.5);
  return vec4<f32>(mix(shot, params.dip.rgb, params.dip.w), 1.0);
}

// How far across the picture a pixel is, from the side the new shot comes from.
fn across(uv: vec2<f32>) -> f32 {
  let along = dot(uv, params.travel.xy);
  return select(1.0 + along, along, params.travel.x + params.travel.y > 0.0);
}

// How much of what an edge uncovers shows at `along` (0..1) of the way it goes.
// It starts and ends wholly outside of that.
fn uncovered(along: f32, progress: f32) -> f32 {
  let soft = params.progress.y;
  let edge = progress * (1.0 + soft);
  return 1.0 - smoothstep(edge - soft, edge, along);
}

fn both(position: vec4<f32>, shown: f32) -> vec4<f32> {
  let at = vec2<i32>(position.xy);
  return vec4<f32>(mix(textureLoad(before, at, 0).rgb, textureLoad(after, at, 0).rgb, shown), 1.0);
}

@fragment
fn wipe(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  return both(position, uncovered(across(position.xy / vec2<f32>(textureDimensions(after))), params.progress.x));
}

@fragment
fn clock(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  var out_from = position.xy - vec2<f32>(textureDimensions(after)) * 0.5;
  if (params.progress.w > 0.5) { out_from.x = -out_from.x; }
  // Once around, from the top.
  let around = fract(atan2(out_from.x, -out_from.y) / 6.2831853 + 1.0);
  // The edge it sets out from is as soft as the one that goes round.
  let start = smoothstep(1.0 - params.progress.y, 1.0, around) * uncovered(0.0, params.progress.x);
  return both(position, max(start, uncovered(around, params.progress.x)));
}

@fragment
fn iris(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let middle = vec2<f32>(textureDimensions(after)) * 0.5;
  let away = length(position.xy - middle) / length(middle);
  let opening = uncovered(away, params.progress.x);
  return both(position, select(opening, 1.0 - uncovered(away, 1.0 - params.progress.x), params.progress.w > 0.5));
}

const BLUR_TAPS = 48.0;

fn blur(position: vec4<f32>, axis: vec2<f32>) -> vec4<f32> {
  let size = vec2<f32>(textureDimensions(after));
  let sigma = max(params.progress.z, 0.001);
  // Three sigmas each way, every pixel of it while there are few enough.
  let taps = i32(clamp(ceil(sigma * 3.0), 1.0, BLUR_TAPS));
  let spread = 3.0 / f32(taps);
  var sum = textureSampleLevel(after, smoothSampler, position.xy / size, 0.0).rgb;
  var total = 1.0;
  for (var i = 1; i <= taps; i++) {
    let x = f32(i) * spread;
    let weight = exp(-0.5 * x * x);
    let away = axis * x * sigma;
    sum += (textureSampleLevel(after, smoothSampler, (position.xy + away) / size, 0.0).rgb
      + textureSampleLevel(after, smoothSampler, (position.xy - away) / size, 0.0).rgb) * weight;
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

@fragment
fn push(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let size = vec2<f32>(textureDimensions(after));
  // In whole pixels, so neither picture softens as it slides.
  let shift = round(params.travel.xy * params.progress.x * size);
  let old = position.xy - shift;
  if (all(old >= vec2<f32>(0.0)) && all(old < size)) {
    return vec4<f32>(textureLoad(before, vec2<i32>(old), 0).rgb, 1.0);
  }
  let new_at = clamp(old + params.travel.xy * size, vec2<f32>(0.0), size - 1.0);
  return vec4<f32>(textureLoad(after, vec2<i32>(new_at), 0).rgb, 1.0);
}
