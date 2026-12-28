// Chromatic aberration, over the lit scene and before the film glow and tone
// mapping: a lens that bends each colour a little differently, so edges far
// from the middle of the picture split into red on one side and blue on the
// other.
//
// Samples run along the line from the middle, red from the far end, blue from
// the near one and green between, so an edge spreads into a smooth fringe
// rather than three separate copies. The split grows with the cube of the
// distance: the middle of the picture, where the action is, stays sharp.

struct Params {
  // Right of the split: how far red and blue part in the corners, as a share of the way there
  shown: f32,
  // Left of it
  before: f32,
  // Where the split is, 0 to 1 across the picture
  split: f32,
};

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var linearSampler: sampler;
@group(0) @binding(2) var scene: texture_2d<f32>;

// Samples each side of the one in place.
const REACH = 3;

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
  let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  return vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let own = textureLoad(scene, vec2<i32>(position.xy), 0);
  let size = vec2<f32>(textureDimensions(scene));
  let uv = position.xy / size;
  let amount = select(params.shown, params.before, uv.x < params.split);
  // From the middle, in pixels; r is 1 in the corners.
  let away = position.xy - size * 0.5;
  let r = length(away) / (length(size) * 0.5);
  let shift = away * r * r * amount;
  // Too little to see.
  if (length(shift) < 0.25) { return own; }

  var sum = vec3<f32>(0.0);
  var total = vec3<f32>(0.0);
  for (var i = -REACH; i <= REACH; i++) {
    let t = f32(i) / f32(REACH);
    let weight = vec3<f32>(max(t, 0.0), 1.0 - abs(t), max(-t, 0.0));
    sum += textureSampleLevel(scene, linearSampler, uv + shift * t / size, 0.0).rgb * weight;
    total += weight;
  }
  return vec4<f32>(sum / total, own.a);
}
