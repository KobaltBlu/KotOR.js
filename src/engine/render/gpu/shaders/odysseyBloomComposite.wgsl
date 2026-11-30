// Odyssey bloom composite: the spread bloom added over the scene
// (blend one, one) at the bloom filter multiplier.

override STRENGTH: f32 = 0.35;
@group(0) @binding(0) var bloom: texture_2d<f32>;
@group(0) @binding(1) var bloomSampler: sampler;
@group(0) @binding(2) var<uniform> viewport: vec4<f32>;

@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> @builtin(position) vec4<f32> {
  let uv = vec2<f32>(f32((index << 1u) & 2u), f32(index & 2u));
  return vec4<f32>(uv * 2.0 - 1.0, 0.0, 1.0);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
  let uv = position.xy / viewport.xy;
  return vec4<f32>(textureSampleLevel(bloom, bloomSampler, uv, 0.0).rgb * STRENGTH, 0.0);
}
