// A machinima transition from one shot (`before`) to the next (`after`), or
// through a colour between them, over the finished scene and under the
// picture filter, the bars, the fades and the HUD.

struct Params {
  // x how far along (0..1), y the edge's softness as a part of the picture
  progress: vec4<f32>,
  // xy the way the new shot travels, as parts of the picture (one of them 0)
  travel: vec4<f32>,
  // rgb the colour of a dip, w how much of it
  dip: vec4<f32>,
};

@group(0) @binding(0) var before: texture_2d<f32>;
@group(0) @binding(1) var after: texture_2d<f32>;
@group(0) @binding(2) var<uniform> params: Params;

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
  return vec4<f32>(mix(textureLoad(after, vec2<i32>(position.xy), 0).rgb, params.dip.rgb, params.dip.w), 1.0);
}

// How far across the picture a pixel is, from the side the new shot comes from.
fn across(uv: vec2<f32>) -> f32 {
  let along = dot(uv, params.travel.xy);
  return select(1.0 + along, along, params.travel.x + params.travel.y > 0.0);
}

@fragment
fn wipe(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let at = vec2<i32>(position.xy);
  let soft = params.progress.y;
  // The edge starts and ends wholly outside the picture.
  let edge = params.progress.x * (1.0 + soft);
  let shown = 1.0 - smoothstep(edge - soft, edge, across(position.xy / vec2<f32>(textureDimensions(after))));
  return vec4<f32>(mix(textureLoad(before, at, 0).rgb, textureLoad(after, at, 0).rgb, shown), 1.0);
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
