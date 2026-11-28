// Odyssey speed blur (accumulation): the frame mixes with a soft 128² copy
// of the last blurred frame, out = mix(current, previous, ratio), and the
// result is copied back down into the 128² history.

struct Params {
  // x ratio
  values: vec4<f32>,
};

@group(0) @binding(0) var current: texture_2d<f32>;
@group(0) @binding(1) var previous: texture_2d<f32>;
@group(0) @binding(2) var linearSampler: sampler;
@group(0) @binding(3) var<uniform> params: Params;

struct VertexOut {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOut {
  let corner = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  let clip = corner * 2.0 - 1.0;
  var out: VertexOut;
  out.position = vec4<f32>(clip, 0.0, 1.0);
  out.uv = vec2<f32>(clip.x * 0.5 + 0.5, 0.5 - clip.y * 0.5);
  return out;
}

@fragment
fn mix_frames(in: VertexOut) -> @location(0) vec4<f32> {
  let curr = textureSampleLevel(current, linearSampler, in.uv, 0.0);
  let prev = textureSampleLevel(previous, linearSampler, in.uv, 0.0);
  return mix(curr, prev, params.values.x);
}

@fragment
fn copy_frame(in: VertexOut) -> @location(0) vec4<f32> {
  return textureSampleLevel(current, linearSampler, in.uv, 0.0);
}
